import { useSyncExternalStore } from 'react';
import type { AppState, Result } from '../../../shared/model';
import {
  copyOfTeam,
  countChanges,
  REPO_TEAM_PREFIX,
  type Team,
  type TeamDraft,
  type TeamEntry,
} from '../../../shared/teams';
import { openSettings } from '../../actions';
import { api } from '../../bridge';
import { useFocusNowAndOnReturn } from '../../hooks';

export const TEAM_SECTION = 'team:';
const NEW_PREFIX = 'new:';

interface TeamUi {
  teams: TeamEntry[] | null;
  drafts: Record<string, TeamDraft>;
}

const EMPTY: TeamUi = { teams: null, drafts: {} };
let current = EMPTY;
let nextDraft = 1;
const listeners = new Set<() => void>();

function publish(next: Partial<TeamUi>) {
  current = { ...current, ...next };
  listeners.forEach((listener) => listener());
}

export function resetTeamsForTests() {
  publish(EMPTY);
}

async function refreshTeams() {
  const teams = await api.teams();
  if (teams) publish({ teams });
}

export function useFreshTeams({ teamSync }: AppState): TeamUi {
  useFocusNowAndOnReturn(() => void refreshTeams(), [teamSync?.syncedAt]);
  return useTeamUi();
}

export function useTeamUi(): TeamUi {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
}

export function openTeam(key: string) {
  openSettings(`${TEAM_SECTION}${key}`);
}

export function draftOf(entry: TeamEntry): TeamDraft | null {
  const { id, team, text, prompts } = entry;
  if (!team) return null;
  return (
    current.drafts[id] ?? { id, team, prompts: {}, seen: { text, prompts } }
  );
}

export function changeDraft(
  key: string,
  draft: TeamDraft,
  change: Partial<Pick<TeamDraft, 'team' | 'prompts'>>,
) {
  const next = { ...draft, ...change };
  const saved = savedTeam(key);
  if (saved && !countChanges(saved, next)) return discardDraft(key);
  publish({ drafts: { ...current.drafts, [key]: next } });
}

export function discardDraft(key: string) {
  const { [key]: _, ...drafts } = current.drafts;
  publish({ drafts });
}

function openNewDraft(draft: TeamDraft) {
  const key = `${NEW_PREFIX}${nextDraft++}`;
  publish({ drafts: { ...current.drafts, [key]: draft } });
  openTeam(key);
}

export function startDraft(team: Team) {
  openNewDraft({ id: null, team, prompts: {}, seen: null });
}

function asNewTeam(draft: TeamDraft, name = draft.team.name): TeamDraft {
  const { id, team, prompts, seen, copiedFrom } = draft;
  const texts = { ...seen?.prompts, ...prompts };
  return {
    id: null,
    team: copyOfTeam(team, name, texts),
    prompts: {},
    seen: null,
    copiedFrom: id?.startsWith(REPO_TEAM_PREFIX) ? id : copiedFrom,
  };
}

export function startCopy(draft: TeamDraft) {
  openNewDraft(asNewTeam(draft, `${draft.team.name} (copy)`));
}

const savedTeam = (id: string | null) =>
  current.teams?.find((entry) => entry.id === id);

function withoutLostFile(draft: TeamDraft): TeamDraft {
  return draft.id && !savedTeam(draft.id) ? asNewTeam(draft) : draft;
}

function keepLaterEdits(id: string, { team, prompts }: TeamDraft) {
  const entry = savedTeam(id);
  const saved = entry && draftOf(entry);
  if (saved) changeDraft(id, saved, { team, prompts });
}

export async function saveDraft(
  key: string,
  draft: TeamDraft,
): Promise<Result<string>> {
  const clean = withoutLostFile(draft);
  const saved = await api.saveTeam(clean);
  await refreshTeams();
  if (!saved.ok) return saved;
  const later = current.drafts[key];
  discardDraft(key);
  if (later && later !== draft)
    keepLaterEdits(saved.value, clean.id ? later : asNewTeam(later));
  return saved;
}

export async function renameTeam(
  entry: TeamEntry,
  name: string,
): Promise<Result<string> | null> {
  const draft = draftOf(entry);
  if (!draft || !entry.team) return null;
  const renamed = { ...draft, team: { ...entry.team, name }, prompts: {} };
  const saved = await saveDraft(entry.id, renamed);
  const edits = current.drafts[entry.id];
  if (saved.ok && edits?.team.name === entry.name)
    changeDraft(entry.id, edits, { team: { ...edits.team, name } });
  return saved;
}

export async function removeTeam(id: string): Promise<Result> {
  const removed = await api.deleteTeam(id);
  if (!removed.ok) return removed;
  discardDraft(id);
  await refreshTeams();
  return removed;
}
