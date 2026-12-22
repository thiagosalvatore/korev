import { useState } from 'react';
import {
  Button,
  cn,
  Dialog,
  Icon,
  Tabs,
  type IconName,
} from '../../../design-system';
import { fileName } from '../../../shared/format';
import type { AppState } from '../../../shared/model';
import { teamToml } from '../../../shared/team-toml';
import {
  countChanges,
  teamProblem,
  type TeamDraft,
  type TeamEntry,
  type TeamFileProblem,
} from '../../../shared/teams';
import { openSettings } from '../../actions';
import { TEAMS_PAGE } from '../../settings/pages';
import { reportFailure, toast } from '../../ui/toast';
import { repoName } from './labels';
import {
  changeDraft,
  discardDraft,
  draftOf,
  openTeam,
  removeTeam,
  saveDraft,
  startCopy,
  useTeamUi,
} from './team-store';
import { GHOST_INPUT, TeamForm } from './TeamForm';
import { BackToTeams, FileTag, MakeDefault } from './TeamHeader';

type View = 'form' | 'file';
const VIEWS = [
  { id: 'form', label: 'Form' },
  { id: 'file', label: 'File' },
];
const TOML_STRINGS =
  /"""(?:\\[\s\S]|[^\\])*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'[^'\n]*'/g;

interface Place {
  icon: IconName;
  path: string;
  about: string;
  saves: string;
}

function aboutYours({ teamSync }: AppState): string {
  return teamSync
    ? `Yours · synced with ${teamSync.repo}`
    : 'Yours · only on this Mac';
}

function placeOf(state: AppState, entry: TeamEntry | null): Place {
  if (!entry)
    return {
      icon: 'folder',
      path: 'Not saved yet',
      about: aboutYours(state),
      saves: 'Save writes a file in ~/.korev/teams.',
    };
  if (!entry.file)
    return {
      icon: 'bot',
      path: 'Built into Korev',
      about: 'Read-only. Copy it to change it.',
      saves: '',
    };
  const file = `.korev/teams/${fileName(entry.file)}`;
  if (!entry.repoId)
    return {
      icon: 'folder',
      path: `~/${file}`,
      about: aboutYours(state),
      saves: `Save writes ~/${file}.`,
    };
  const repo = repoName(state, entry.repoId);
  return {
    icon: 'git-branch',
    path: `${repo}/${file}`,
    about: `Everyone who works in ${repo} gets it`,
    saves: `Save writes the file in your ${repo} checkout and does not commit it.`,
  };
}

function FileView({
  text,
  errorLine,
}: {
  text: string;
  errorLine: number | null;
}) {
  return (
    <section aria-label="File" className="mt-7">
      <p className="mt-0 mb-2.5 text-xs text-fg-3">
        Edit it in any editor and Korev picks up the change.
      </p>
      <pre className="m-0 overflow-x-auto rounded-lg border border-border-1 bg-inset px-4 py-3.5 font-mono text-xs leading-5 text-fg-2">
        {text.split('\n').map((line, index) => (
          <div
            // oxlint-disable-next-line react/no-array-index-key
            key={index}
            className={cn(
              'min-h-5',
              index + 1 === errorLine && 'bg-danger-subtle text-danger-text',
            )}
          >
            {line}
          </div>
        ))}
      </pre>
    </section>
  );
}

function ProblemCard({ problem }: { problem: TeamFileProblem }) {
  return (
    <div
      role="alert"
      className="mt-4 flex gap-2.5 rounded-lg border border-danger/35 bg-danger-subtle px-3.5 py-3 text-sm"
    >
      <Icon
        name="triangle-alert"
        size={14}
        className="mt-0.5 flex-none text-danger-text"
      />
      <div>
        <div className="font-semibold text-fg-1">
          {problem.line
            ? `This file has an error on line ${problem.line}`
            : 'This file has an error'}
        </div>
        <div className="mt-0.5 text-fg-2">
          {problem.message}. No mission can start with this team until the file
          is right.
        </div>
      </div>
    </div>
  );
}

function BrokenTeam({ state, entry }: { state: AppState; entry: TeamEntry }) {
  return (
    <>
      <BackToTeams />
      <h1 className="m-0 truncate type-h2 text-fg-1">{entry.name}</h1>
      <FileTag {...placeOf(state, entry)} />
      {entry.problem ? <ProblemCard problem={entry.problem} /> : null}
      {entry.text === undefined ? null : (
        <FileView text={entry.text} errorLine={entry.problem?.line ?? null} />
      )}
    </>
  );
}

function DeleteTeam({ entry }: { entry: TeamEntry }) {
  const [asking, setAsking] = useState(false);
  const remove = async () => {
    if (reportFailure(await removeTeam(entry.id))) openSettings(TEAMS_PAGE);
  };
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
        Delete
      </Button>
      <Dialog
        open={asking}
        onClose={() => setAsking(false)}
        title={`Delete ${entry.name}?`}
        description="This deletes the file of the team. Missions that already use it keep their copy."
        footer={
          <>
            <Button onClick={() => setAsking(false)}>Cancel</Button>
            <Button variant="danger" onClick={remove}>
              Delete team
            </Button>
          </>
        }
      />
    </>
  );
}

function hasComments(toml: string): boolean {
  return toml.replace(TOML_STRINGS, '').includes('#');
}

function SaveBar({
  id,
  draft,
  entry,
  saves,
}: {
  id: string;
  draft: TeamDraft;
  entry: TeamEntry | null;
  saves: string;
}) {
  const problem = teamProblem(draft.team);
  const changes = entry ? countChanges(entry, draft) : 0;
  const losesComments = entry !== null && hasComments(draft.seen?.text ?? '');
  const discard = () => {
    discardDraft(id);
    if (!entry) openSettings(TEAMS_PAGE);
  };
  const save = async () => {
    const saved = await saveDraft(id, draft);
    if (!reportFailure(saved)) return;
    toast('Saved. The next mission you start uses it.', 'success');
    if (!entry) openTeam(saved.value);
  };
  return (
    <div
      role="region"
      aria-label="Unsaved changes"
      className="sticky bottom-0 z-10 -mx-8 mt-8 -mb-8 flex items-center gap-2.5 border-t border-border-2 bg-surface px-8 py-3"
    >
      <div className="min-w-0 flex-1 text-sm">
        <span
          className={cn(
            'font-medium',
            problem ? 'text-danger-text' : 'text-fg-1',
          )}
        >
          {problem ??
            (entry
              ? `${changes} unsaved ${changes === 1 ? 'change' : 'changes'}`
              : 'New team, not saved')}
        </span>
        <span className="ml-2 text-xs text-fg-3">
          {problem ? 'Fill it in or remove it to save.' : saves}
          {losesComments && !problem
            ? ' It removes the comments in the file.'
            : null}
        </span>
      </div>
      <Button size="sm" variant="ghost" onClick={discard}>
        Discard
      </Button>
      <Button
        size="sm"
        variant="primary"
        disabled={problem !== null}
        onClick={save}
      >
        Save
      </Button>
    </div>
  );
}

function EditTeam({
  state,
  teams,
  id,
  entry,
  draft,
}: {
  state: AppState;
  teams: TeamEntry[];
  id: string;
  entry: TeamEntry | null;
  draft: TeamDraft;
}) {
  const [view, setView] = useState<View>('form');
  const { drafts } = useTeamUi();
  const { team } = draft;
  const isDirty = id in drafts;
  const readOnly = entry?.source === 'built-in';
  const isPersonal = entry === null || entry.source === 'personal';
  const place = placeOf(state, entry);
  const text = isDirty ? null : entry?.text;

  function copy() {
    startCopy(draft);
    if (!isPersonal) discardDraft(id);
  }

  function sharedWith(file: string): string[] {
    return teams
      .filter((other) => other.id !== id && other.repoId === entry?.repoId)
      .filter((other) => Object.hasOwn(other.prompts ?? {}, file))
      .map(({ name }) => name);
  }

  return (
    <>
      <BackToTeams />
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-60 flex-1">
          <input
            aria-label="Team name"
            className={cn(
              GHOST_INPUT,
              '-ml-2 h-9 w-full px-2 type-h2 disabled:opacity-100',
            )}
            disabled={readOnly}
            value={team.name}
            placeholder="Team name"
            onChange={(event) =>
              changeDraft(id, draft, {
                team: { ...team, name: event.target.value },
              })
            }
          />
          <FileTag {...place} />
        </div>
        <div className="flex items-center gap-2">
          {entry ? <MakeDefault state={state} id={id} /> : null}
          <Tabs
            variant="pill"
            tabs={VIEWS}
            value={view}
            onChange={(next) => setView(next as View)}
          />
          {entry ? (
            <Button size="sm" onClick={copy}>
              {isPersonal ? 'Copy' : 'Copy to personal'}
            </Button>
          ) : null}
          {entry && isPersonal ? <DeleteTeam entry={entry} /> : null}
        </div>
      </div>
      {readOnly && !team.description ? null : (
        <input
          aria-label="What this team is for"
          className={cn(
            GHOST_INPUT,
            'mt-3 -ml-2 h-7 w-full px-2 text-sm text-fg-2',
          )}
          disabled={readOnly}
          value={team.description}
          placeholder="What is this team for?"
          onChange={(event) =>
            changeDraft(id, draft, {
              team: { ...team, description: event.target.value },
            })
          }
        />
      )}
      {view === 'file' ? (
        <FileView text={text ?? teamToml(team)} errorLine={null} />
      ) : (
        <TeamForm
          state={state}
          team={team}
          repoId={entry?.repoId ?? null}
          prompts={{ ...draft.seen?.prompts, ...draft.prompts }}
          sharedWith={sharedWith}
          readOnly={readOnly}
          onChange={(next) => changeDraft(id, draft, { team: next })}
          onPromptFile={(file, prompt) =>
            changeDraft(id, draft, {
              prompts: { ...draft.prompts, [file]: prompt },
            })
          }
        />
      )}
      {isDirty ? (
        <SaveBar id={id} draft={draft} entry={entry} saves={place.saves} />
      ) : null}
    </>
  );
}

export function TeamPage({
  state,
  teams,
  id,
  entry,
}: {
  state: AppState;
  teams: TeamEntry[];
  id: string;
  entry: TeamEntry | null;
}) {
  const { drafts } = useTeamUi();
  const draft = entry ? draftOf(entry) : drafts[id];
  if (draft)
    return (
      <EditTeam
        state={state}
        teams={teams}
        id={id}
        entry={entry}
        draft={draft}
      />
    );
  return entry ? <BrokenTeam state={state} entry={entry} /> : null;
}
