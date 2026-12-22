import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Badge,
  Button,
  cn,
  IconButton,
  Input,
  LoadingRing,
  Select,
} from '../../../design-system';
import {
  REPO_CHECK_TIMES,
  type Repo,
  type RepoCheck,
  type RepoCheckTime,
  type TriedCheck,
} from '../../../shared/model';
import {
  FILE_LAYERS,
  type RepoLayer,
  type RepoSettingsView,
} from '../../../shared/repo-settings';
import { api } from '../../bridge';
import { useRepoSettingsView } from '../../settings/useRepoSettingsView';
import { reportFailure, toast } from '../../ui/toast';
import { CHECK_TIME_LABELS, counted, errorText, settled } from './check-times';
import { FindChecks } from './FindChecks';
import { OutputBox } from './OutputBox';

export interface RepoChecksProps {
  repo: Repo;
}

const SHARED_LAYER = 'settings.toml';
const NEW_CHECK: RepoCheck = { name: '', run: '', when: 'each-task' };
const TIME_OPTIONS = REPO_CHECK_TIMES.map((value) => ({
  value,
  label: CHECK_TIME_LABELS[value],
}));
const ACTIONS = 'flex flex-wrap items-center gap-1.5 p-3';
const ROW =
  'grid grid-cols-[minmax(80px,140px)_minmax(0,1fr)_150px_60px] items-center gap-3 px-3 py-2.5';

function isReadOnly(view: RepoSettingsView): boolean {
  const layer = view.sources.checks;
  if (layer === SHARED_LAYER) return view.commentsInSettingsFile;
  return FILE_LAYERS.includes(layer);
}

function CheckField({
  label,
  value,
  mono,
  readOnly,
  onSave,
}: {
  label: string;
  value: string;
  mono?: boolean;
  readOnly: boolean;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [shownValue, setShownValue] = useState(value);
  if (value !== shownValue) {
    setShownValue(value);
    setDraft(value);
  }
  const save = () => {
    const text = draft.trim();
    if (!text) return setDraft(value);
    if (text !== value) onSave(text);
  };
  return (
    <Input
      aria-label={label}
      placeholder={label}
      mono={mono}
      readOnly={readOnly}
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
      }}
    />
  );
}

function CheckRow({
  repo,
  check,
  readOnly,
  trying,
  tried,
  onTry,
  onStop,
  onChange,
  onRemove,
}: {
  repo: Repo;
  check: RepoCheck;
  readOnly: boolean;
  trying: string | null;
  tried: TriedCheck | undefined;
  onTry: () => void;
  onStop: () => void;
  onChange: (check: RepoCheck) => void;
  onRemove: () => void;
}) {
  const isTrying = trying === check.run;
  return (
    <li className="border-b border-border-1">
      <div className={ROW}>
        <CheckField
          label="Name"
          value={check.name}
          readOnly={readOnly}
          onSave={(name) => onChange({ ...check, name })}
        />
        <CheckField
          label="Command"
          mono
          value={check.run}
          readOnly={readOnly}
          onSave={(run) => onChange({ ...check, run })}
        />
        <Select
          ariaLabel="When"
          options={TIME_OPTIONS}
          value={check.when}
          disabled={readOnly}
          onChange={(when) =>
            onChange({ ...check, when: when as RepoCheckTime })
          }
        />
        <span className="flex items-center justify-end">
          {isTrying ? (
            <>
              <LoadingRing size={14} className="mx-1.5 text-accent-text" />
              <IconButton
                icon="circle-stop"
                size="sm"
                label={`Stop ${check.name}`}
                onClick={onStop}
              />
            </>
          ) : (
            <IconButton
              icon="play"
              size="sm"
              label={`Try ${check.name} on the main branch`}
              disabled={trying !== null}
              onClick={onTry}
            />
          )}
          {readOnly || isTrying ? null : (
            <IconButton
              icon="x"
              size="sm"
              label={`Remove ${check.name}`}
              onClick={onRemove}
            />
          )}
        </span>
      </div>
      {tried ? <TryResult name={check.name} tried={tried} /> : null}
    </li>
  );
}

const TRY_RESULTS: Record<TriedCheck['state'], [string, string]> = {
  passed: ['This command passes on the main branch.', 'text-success-text'],
  failed: ['This command fails on the main branch.', 'text-danger-text'],
  'not-finished': ['Korev could not finish this command.', 'text-warning-text'],
};

function TryResult({ name, tried }: { name: string; tried: TriedCheck }) {
  const [text, color] = TRY_RESULTS[tried.state];
  return (
    <div className="px-3 pb-3" role="status">
      <p className={cn('m-0 text-xs', color)}>{text}</p>
      {tried.state === 'passed' || !tried.output ? null : (
        <OutputBox name={name} output={tried.output} />
      )}
    </div>
  );
}

function NewCheckForm({
  onAdd,
  onCancel,
}: {
  onAdd: (check: RepoCheck) => void;
  onCancel: () => void;
}) {
  const [check, setCheck] = useState(NEW_CHECK);
  const run = check.run.trim();
  return (
    <form
      aria-label="New check"
      onSubmit={(event) => {
        event.preventDefault();
        if (run) onAdd({ ...check, name: check.name.trim() || run, run });
      }}
    >
      <div className={ROW}>
        <Input
          aria-label="Name"
          placeholder="Name"
          autoFocus
          value={check.name}
          onChange={(event) => setCheck({ ...check, name: event.target.value })}
        />
        <Input
          aria-label="Command"
          placeholder="Command"
          mono
          value={check.run}
          onChange={(event) => setCheck({ ...check, run: event.target.value })}
        />
        <Select
          ariaLabel="When"
          options={TIME_OPTIONS}
          value={check.when}
          onChange={(when) =>
            setCheck({ ...check, when: when as RepoCheckTime })
          }
        />
      </div>
      <div className={ACTIONS}>
        <Button type="submit" size="sm" variant="primary" disabled={!run}>
          Add check
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ReadOnlyNote({ repo, layer }: { repo: Repo; layer: RepoLayer }) {
  return (
    <div className={ACTIONS}>
      <p className="m-0 min-w-0 flex-1 text-xs text-fg-3">
        {layer === SHARED_LAYER
          ? 'Your settings file has comments, and Korev would remove them. Change these checks in the file.'
          : 'These checks come from a settings file. Change them there.'}
      </p>
      <Button
        size="sm"
        variant="secondary"
        onClick={() => void api.openRepoSettingsFile(repo.id, layer)}
      >
        Open the file
      </Button>
    </div>
  );
}

function AddChecks({
  repo,
  checks,
  onAdd,
}: {
  repo: Repo;
  checks: RepoCheck[];
  onAdd: (added: RepoCheck[]) => Promise<boolean>;
}) {
  const [open, setOpen] = useState<'form' | 'finder' | null>(null);
  const close = () => setOpen(null);
  const addFound = async (found: RepoCheck[]) => {
    close();
    if (await onAdd(found))
      toast(
        `Added ${counted(found.length, 'check')} to ${repo.name}`,
        'success',
      );
  };
  if (open === 'form')
    return (
      <NewCheckForm
        onAdd={(check) => {
          close();
          void onAdd([check]);
        }}
        onCancel={close}
      />
    );
  return (
    <div className={ACTIONS}>
      <Button
        size="sm"
        variant="secondary"
        icon="search"
        onClick={() => setOpen('finder')}
      >
        Find checks
      </Button>
      <Button
        size="sm"
        variant="ghost"
        icon="plus"
        onClick={() => setOpen('form')}
      >
        Add one by hand
      </Button>
      {open === 'finder' ? (
        <FindChecks
          repo={repo}
          current={checks}
          onAdd={(found) => void addFound(found)}
          onClose={close}
        />
      ) : null}
    </div>
  );
}

function useTries(repo: Repo, checks: RepoCheck[]) {
  const [trying, setTrying] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, TriedCheck | null>>({});
  const isStopped = useRef(false);
  const stop = useCallback(() => {
    isStopped.current = true;
    void api.stopTry(repo.id);
  }, [repo.id]);
  const isShown = checks.some(({ run }) => run === trying);
  useEffect(() => {
    if (isShown) return stop;
  }, [isShown, stop]);

  const tryCheck = async (check: RepoCheck, saved: Promise<unknown>) => {
    const { run } = check;
    isStopped.current = false;
    setTrying(run);
    setResults((before) => ({ ...before, [run]: null }));
    await saved;
    if (isStopped.current) return setTrying(null);
    const result = await api.tryCheck(repo.id, check).catch(
      (error): TriedCheck => ({
        state: 'not-finished',
        output: errorText(error),
      }),
    );
    setTrying(null);
    setResults((before) => ({ ...before, [run]: result }));
  };
  return { trying, results, tryCheck, stop };
}

function ChecksTable({
  repo,
  view,
  reload,
}: {
  repo: Repo;
  view: RepoSettingsView;
  reload: () => void;
}) {
  const [checks, setChecks] = useState(view.checks);
  const [shownView, setShownView] = useState(view);
  if (view !== shownView) {
    setShownView(view);
    setChecks(view.checks);
  }
  const readOnly = isReadOnly(view);
  const layer = view.sources.checks;
  const { trying, results, tryCheck, stop } = useTries(repo, checks);
  const lastSave = useRef<Promise<unknown>>(Promise.resolve());

  const save = async (next: RepoCheck[]) => {
    setChecks(next);
    const target = layer === SHARED_LAYER ? 'file' : 'app';
    const saving = settled(
      api.saveRepoSettings(repo.id, { checks: next }, target),
    );
    lastSave.current = saving;
    const result = await saving;
    reload();
    return reportFailure(result);
  };

  return (
    <div className="rounded-lg bg-surface">
      {checks.length ? (
        <ul className="m-0 list-none p-0">
          {checks.map((check, index) => (
            <CheckRow
              key={index}
              repo={repo}
              check={check}
              readOnly={readOnly}
              trying={trying}
              tried={results[check.run] ?? undefined}
              onTry={() => void tryCheck(check, lastSave.current)}
              onStop={stop}
              onChange={(changed) => void save(checks.with(index, changed))}
              onRemove={() => void save(checks.toSpliced(index, 1))}
            />
          ))}
        </ul>
      ) : (
        <p className="m-0 border-b border-border-1 p-3 text-sm text-fg-2">
          No checks. Korev goes straight from the build to the review here.
        </p>
      )}
      {readOnly ? (
        <ReadOnlyNote repo={repo} layer={layer} />
      ) : (
        <AddChecks
          repo={repo}
          checks={checks}
          onAdd={(added) => save([...checks, ...added])}
        />
      )}
    </div>
  );
}

export function RepoChecks({ repo }: RepoChecksProps) {
  const [view, reload] = useRepoSettingsView(repo);
  const titleId = useId();
  if (!view) return null;
  const shared = view.sources.checks === SHARED_LAYER;
  return (
    <section aria-labelledby={titleId} className="mb-6">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <h2 id={titleId} className="m-0 text-sm font-semibold text-fg-1">
          Checks
        </h2>
        {shared ? <Badge>shared</Badge> : null}
        <span className="text-xs text-fg-3">
          Commands that must pass before a task is done. Every team runs them.
        </span>
      </div>
      <ChecksTable key={repo.id} repo={repo} view={view} reload={reload} />
    </section>
  );
}
