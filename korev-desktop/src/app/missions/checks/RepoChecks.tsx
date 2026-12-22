import { useEffect, useId, useState } from 'react';
import {
  Badge,
  Button,
  IconButton,
  Input,
  Select,
} from '../../../design-system';
import {
  REPO_CHECK_TIMES,
  type Repo,
  type RepoCheck,
  type RepoCheckTime,
} from '../../../shared/model';
import {
  FILE_LAYERS,
  type RepoSettingsView,
} from '../../../shared/repo-settings';
import { api } from '../../bridge';
import { useRepoSettingsView } from '../../settings/RepoSettings';
import { reportFailure, toast } from '../../ui/toast';
import { CHECK_TIME_LABELS, counted } from './check-times';
import { FindChecks } from './FindChecks';

export interface RepoChecksProps {
  repo: Repo;
}

const SHARED_LAYER = 'settings.toml';
const NEW_CHECK: RepoCheck = { name: '', run: '', when: 'each-task' };
const TIME_OPTIONS = REPO_CHECK_TIMES.map((value) => ({
  value,
  label: CHECK_TIME_LABELS[value],
}));
const ROW =
  'grid grid-cols-[minmax(80px,140px)_minmax(0,1fr)_150px_28px] items-center gap-3 border-b border-border-1 px-3 py-2.5';

function isReadOnly(view: RepoSettingsView): boolean {
  const layer = view.sources.checks;
  if (layer === SHARED_LAYER) return view.commentsInSettingsFile;
  return FILE_LAYERS.includes(layer);
}

function CheckField({
  label,
  value,
  mono,
  autoFocus,
  readOnly,
  onSave,
}: {
  label: string;
  value: string;
  mono?: boolean;
  autoFocus?: boolean;
  readOnly: boolean;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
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
      autoFocus={autoFocus}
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
  check,
  readOnly,
  isNew,
  onChange,
  onRemove,
}: {
  check: RepoCheck;
  readOnly: boolean;
  isNew: boolean;
  onChange: (check: RepoCheck) => void;
  onRemove: () => void;
}) {
  return (
    <li className={ROW}>
      <CheckField
        label="Name"
        value={check.name}
        autoFocus={isNew && !check.name}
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
        onChange={(when) => onChange({ ...check, when: when as RepoCheckTime })}
      />
      {readOnly ? null : (
        <IconButton
          icon="x"
          size="sm"
          label={`Remove ${check.name || 'this check'}`}
          onClick={onRemove}
        />
      )}
    </li>
  );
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
  const [draft, setDraft] = useState<RepoCheck | null>(null);
  const [finding, setFinding] = useState(false);
  useEffect(() => setChecks(view.checks), [view]);
  const readOnly = isReadOnly(view);
  const layer = view.sources.checks;

  const save = async (next: RepoCheck[]) => {
    setChecks(next);
    const target = layer === SHARED_LAYER ? 'file' : 'app';
    const result = await api.saveRepoSettings(
      repo.id,
      { checks: next },
      target,
    );
    reload();
    return reportFailure(result);
  };
  const changeDraft = (check: RepoCheck) => {
    if (!check.run) return setDraft(check);
    setDraft(null);
    void save([...checks, { ...check, name: check.name || check.run }]);
  };
  const addFound = async (found: RepoCheck[]) => {
    setFinding(false);
    if (await save([...checks, ...found]))
      toast(
        `Added ${counted(found.length, 'check')} to ${repo.name}`,
        'success',
      );
  };

  return (
    <>
      <div className="rounded-lg bg-surface">
        <ul className="m-0 list-none p-0">
          {checks.map((check, index) => (
            <CheckRow
              key={index}
              check={check}
              readOnly={readOnly}
              isNew={false}
              onChange={(changed) => void save(checks.with(index, changed))}
              onRemove={() => void save(checks.toSpliced(index, 1))}
            />
          ))}
          {draft ? (
            <CheckRow
              check={draft}
              readOnly={false}
              isNew
              onChange={changeDraft}
              onRemove={() => setDraft(null)}
            />
          ) : null}
        </ul>
        {checks.length || draft ? null : (
          <p className="m-0 border-b border-border-1 p-3 text-sm text-fg-2">
            No checks. Korev goes straight from the build to the review here.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5 p-3">
          {readOnly ? (
            <>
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
            </>
          ) : (
            <>
              <Button
                size="sm"
                variant="secondary"
                icon="search"
                onClick={() => setFinding(true)}
              >
                Find checks
              </Button>
              <Button
                size="sm"
                variant="ghost"
                icon="plus"
                disabled={draft !== null}
                onClick={() => setDraft(NEW_CHECK)}
              >
                Add one by hand
              </Button>
            </>
          )}
        </div>
      </div>
      {finding ? (
        <FindChecks
          repo={repo}
          current={checks}
          onAdd={(found) => void addFound(found)}
          onClose={() => setFinding(false)}
        />
      ) : null}
    </>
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
