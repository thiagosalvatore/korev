import type { ReactNode } from 'react';
import { Badge, Button, Icon } from '../../../design-system';
import type { AppState } from '../../../shared/model';
import {
  AUTO_TEAM_ID,
  autoTeam,
  BUILDER_ROLE,
  type Team,
  type TeamDraft,
  type TeamEntry,
} from '../../../shared/teams';
import { reportFailure } from '../../ui/toast';
import {
  aboutTeam,
  membersOf,
  repoName,
  teamGroups,
  teamIcon,
  type TeamGroup,
} from './labels';
import { SyncConflicts, SyncLine } from './TeamSync';
import { openTeam, renameTeam, startDraft } from './team-store';

type Drafts = Record<string, TeamDraft>;

function newTeam(state: AppState): Team {
  const auto = autoTeam(state.settings);
  const { claudeAccount: _, ...builder } = auto.roles[0];
  return {
    ...auto,
    name: 'New team',
    description: '',
    addAgents: 'ask',
    roles: [{ ...builder, id: BUILDER_ROLE }],
  };
}

function Card({
  icon,
  name,
  badges,
  about,
  footer,
  onOpen,
}: {
  icon: ReturnType<typeof teamIcon>;
  name: string;
  badges: ReactNode;
  about: string;
  footer: ReactNode;
  onOpen: () => void;
}) {
  return (
    <article className="relative flex flex-col gap-2 rounded-lg bg-surface p-4 hover:bg-raised">
      <div className="flex min-h-5 items-center gap-2">
        <Icon name={icon} size={14} className="flex-none text-fg-3" />
        <button
          type="button"
          className="min-w-0 flex-1 cursor-pointer truncate border-0 bg-transparent p-0 text-left text-sm font-medium text-fg-1 after:absolute after:inset-0 after:rounded-lg focus-visible:shadow-none focus-visible:after:shadow-focus"
          onClick={onOpen}
        >
          {name}
        </button>
        {badges}
      </div>
      <p className="m-0 flex-1 text-sm text-fg-2">{about}</p>
      {footer}
    </article>
  );
}

function Members({ children }: { children: ReactNode }) {
  return <p className="m-0 truncate text-xs text-fg-3">{children}</p>;
}

function DraftCard({ id, draft }: { id: string; draft: TeamDraft }) {
  return (
    <Card
      icon={teamIcon(id)}
      name={draft.team.name || 'No name yet'}
      badges={<Badge tone="warning">not saved</Badge>}
      about={aboutTeam(draft.team)}
      footer={<Members>{membersOf(id, draft.team)}</Members>}
      onOpen={() => openTeam(id)}
    />
  );
}

const isYours = ({ key }: TeamGroup) => key === 'personal';

function sameNameIn(entry: TeamEntry, teams: TeamEntry[]): string | null {
  if (entry.source !== 'personal') return null;
  const twin = teams.find(({ repoId, name }) => repoId && name === entry.name);
  return twin?.repoId ?? null;
}

async function renameMine(entry: TeamEntry) {
  const renamed = await renameTeam(entry, `${entry.name} (mine)`);
  if (renamed) reportFailure(renamed);
}

function aboutEntry(
  { team, problem }: TeamEntry,
  sameName: string | null,
): string {
  if (sameName)
    return `${sameName} has a team with this name, so Korev uses that one in ${sameName}.`;
  if (team) return aboutTeam(team);
  return problem?.line
    ? `Line ${problem.line}: ${problem.message}`
    : (problem?.message ?? '');
}

function EntryCard({
  state,
  entry,
  teams,
  drafts,
}: {
  state: AppState;
  entry: TeamEntry;
  teams: TeamEntry[];
  drafts: Drafts;
}) {
  const { id, team } = entry;
  const twinRepo = sameNameIn(entry, teams);
  const isDefault = id === (state.settings.defaultTeam ?? AUTO_TEAM_ID);
  const cost = team?.limits.cost ?? null;
  const losesPrompts =
    state.teamSync !== undefined &&
    entry.source === 'personal' &&
    Object.keys(entry.prompts ?? {}).length > 0;
  return (
    <Card
      icon={teamIcon(id)}
      name={entry.name}
      badges={
        <>
          {isDefault ? <Badge tone="accent">Default</Badge> : null}
          {team ? null : <Badge tone="danger">Error in the file</Badge>}
          {twinRepo ? <Badge tone="warning">Same name</Badge> : null}
          {drafts[id] ? <Badge tone="warning">not saved</Badge> : null}
          {losesPrompts ? (
            <Badge tone="warning">Prompt file not synced</Badge>
          ) : null}
          {cost === null ? null : <Badge>${cost} limit</Badge>}
        </>
      }
      about={aboutEntry(entry, twinRepo && repoName(state, twinRepo))}
      footer={
        twinRepo ? (
          <div className="relative z-10 w-fit">
            <Button size="sm" onClick={() => renameMine(entry)}>
              Rename mine
            </Button>
          </div>
        ) : team ? (
          <Members>{membersOf(id, team)}</Members>
        ) : null
      }
      onOpen={() => openTeam(id)}
    />
  );
}

function Group({
  group,
  beside,
  notice,
  children,
}: {
  group: TeamGroup;
  beside?: ReactNode;
  notice?: ReactNode;
  children: ReactNode[];
}) {
  return (
    <section aria-label={group.title} className="mt-8">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 className="m-0 text-md font-semibold text-fg-1">{group.title}</h2>
        {beside}
      </div>
      <p className="mt-0.5 mb-3 text-sm text-fg-3">{group.about}</p>
      {notice}
      {children.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-3">
          {children}
        </div>
      ) : (
        <p className="m-0 text-sm text-fg-3">{group.empty}</p>
      )}
    </section>
  );
}

export function TeamList({
  state,
  teams,
  drafts,
}: {
  state: AppState;
  teams: TeamEntry[];
  drafts: Drafts;
}) {
  const defaultId = state.settings.defaultTeam ?? AUTO_TEAM_ID;
  const defaultName = teams.find(({ id }) => id === defaultId)?.name ?? 'Auto';
  const unsaved = Object.entries(drafts).filter(
    ([key]) => !teams.some(({ id }) => id === key),
  );
  return (
    <>
      <div className="flex items-start gap-6">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 mb-2 type-h2 text-fg-1">Teams</h1>
          <p className="m-0 max-w-[720px] text-sm text-fg-2">
            A team says which agents work on a mission and what each one does.
            New missions use{' '}
            <span className="font-medium text-fg-1">{defaultName}</span>. You
            can pick another team next to the start box.
          </p>
        </div>
        <Button
          variant="primary"
          icon="plus"
          onClick={() => startDraft(newTeam(state))}
        >
          New team
        </Button>
      </div>
      {teamGroups(state, teams).map((group) => (
        <Group
          key={group.key}
          group={group}
          beside={isYours(group) ? <SyncLine state={state} /> : null}
          notice={isYours(group) ? <SyncConflicts state={state} /> : null}
        >
          {[
            ...group.teams.map((entry) => (
              <EntryCard
                key={entry.id}
                state={state}
                entry={entry}
                teams={teams}
                drafts={drafts}
              />
            )),
            ...(isYours(group) ? unsaved : []).map(([id, draft]) => (
              <DraftCard key={id} id={id} draft={draft} />
            )),
          ]}
        </Group>
      ))}
    </>
  );
}
