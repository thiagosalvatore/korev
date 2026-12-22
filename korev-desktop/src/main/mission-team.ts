import type { Repo, Result, SendOptions } from '../shared/model';
import {
  AUTO_TEAM_ID,
  autoTeam,
  DEFAULT_TEAM_ID,
  loadout,
  tidyTeam,
  type Team,
  type TeamCheck,
  type TeamDraft,
} from '../shared/teams';
import {
  approveTypedCommands,
  approveYourCommands,
  rememberCopied,
} from './command-approval';
import type { Context } from './context';
import {
  isPersonalTeam,
  listTeams,
  teamForMission,
  type TeamPlaces,
} from './team-files';
import { deleteTeam, newChecks, saveTeam } from './team-saving';

const TEAM_NOT_FOUND =
  'This team is gone, or it belongs to another repository. Choose another team.';

export interface MissionTeam {
  id: string;
  copy: Team;
}

export interface MissionChoices {
  team?: string;
  picksModel: boolean;
  worksAlone?: boolean;
}

function auto(ctx: Context): MissionTeam {
  return { id: AUTO_TEAM_ID, copy: autoTeam(ctx.store.state.settings) };
}

export function teamPlaces({ deps, store }: Context): TeamPlaces {
  const { repos, settings } = store.state;
  return { home: deps.home, repos, settings };
}

function commandsOf(checks: TeamCheck[]) {
  return checks.map(({ name, run }) => ({ name, value: run }));
}

function approveChecks(ctx: Context, repoId: string, checks: TeamCheck[]) {
  approveTypedCommands(ctx, repoId, commandsOf(checks));
}

export async function saveTypedTeam(
  ctx: Context,
  draft: TeamDraft,
): Promise<Result<string>> {
  const places = teamPlaces(ctx);
  const teams = await listTeams(places);
  const before = teams.find(({ id }) => id === draft.id);
  const team = tidyTeam(draft.team);
  const saved = await saveTeam(places, { ...draft, team });
  if (!saved.ok) return saved;
  if (before?.repoId)
    approveChecks(ctx, before.repoId, newChecks(before.team, team));
  if (draft.copiedFrom)
    rememberCopied(
      ctx,
      teams.find(({ id }) => id === draft.copiedFrom)?.repoId ?? null,
      team.checks.map(({ run }) => run),
    );
  return saved;
}

export async function deleteYourTeam(
  ctx: Context,
  id: string,
): Promise<Result> {
  const deleted = await deleteTeam(teamPlaces(ctx), id);
  const { settings } = ctx.store.state;
  if (!deleted.ok || settings.defaultTeam !== id) return deleted;
  settings.defaultTeam = null;
  ctx.store.save();
  ctx.emitState();
  return deleted;
}

function approveYourChecks(ctx: Context, team: MissionTeam, repos: Repo[]) {
  if (!isPersonalTeam(team.id)) return;
  const commands = commandsOf(team.copy.checks);
  for (const repo of repos) approveYourCommands(ctx, repo.id, commands);
}

export async function pickTeam(
  ctx: Context,
  chosen: string | null | undefined,
  repoIds: string[],
): Promise<Result<MissionTeam | null>> {
  if (!chosen) return { ok: true, value: null };
  const { repos, settings } = ctx.store.state;
  const places = teamPlaces(ctx);
  const isDefault = chosen === DEFAULT_TEAM_ID;
  const id = isDefault ? (settings.defaultTeam ?? AUTO_TEAM_ID) : chosen;
  const found = await teamForMission(places, id, repoIds);
  if (!found.ok) return found;
  if (!found.value)
    return isDefault
      ? { ok: true, value: auto(ctx) }
      : { ok: false, message: TEAM_NOT_FOUND };
  const team = { id: found.value.id, copy: found.value.team };
  approveYourChecks(
    ctx,
    team,
    repos.filter((repo) => repoIds.includes(repo.id)),
  );
  return { ok: true, value: team };
}

export function plansFirst(team: MissionTeam | null): boolean {
  return team?.copy.addAgents === 'always-ask';
}

export function leadTask(
  ctx: Context,
  task: SendOptions,
  team: MissionTeam | null,
  { picksModel, worksAlone }: Omit<MissionChoices, 'team'>,
): SendOptions {
  if (!team) return task;
  return {
    ...task,
    ...(!picksModel && loadout(team.copy.lead, ctx.store.state.settings)),
    planMode: task.planMode || (plansFirst(team) && !worksAlone),
  };
}
