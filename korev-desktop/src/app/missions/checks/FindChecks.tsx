import { useEffect, useState } from 'react';
import { Button, Dialog, LoadingRing } from '../../../design-system';
import type {
  FoundCheck,
  FoundChecks,
  Repo,
  RepoCheck,
} from '../../../shared/model';
import { api } from '../../bridge';
import { CHECK_TIME_LABELS, counted } from './check-times';

const SHOWN_FILES = 3;
const SHOWN_LEFT_OUT = 8;
const DIALOG_WIDTH = 'min(640px, calc(100vw - 32px))';

function listed(names: string[], shown: number): string {
  const rest = names.length - shown;
  if (rest <= 0) return new Intl.ListFormat('en').format(names);
  return `${names.slice(0, shown).join(', ')} and ${rest} more`;
}

function whyFound({ file, inCi, when }: FoundCheck): string {
  const ci = inCi ? 'Your CI runs it.' : 'Your CI does not run it.';
  const slow =
    when === 'before-pr'
      ? ' It looks slow, so it runs once, before the PR.'
      : '';
  return `${file}. ${ci}${slow}`;
}

function FoundRow({
  check,
  added,
  picked,
  onToggle,
}: {
  check: FoundCheck;
  added: boolean;
  picked: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="border-b border-border-1 last:border-b-0">
      <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 has-disabled:cursor-default has-disabled:opacity-60">
        <input
          type="checkbox"
          className="mt-0.5 flex-none"
          aria-label={`Add ${check.name}`}
          checked={added || picked}
          disabled={added}
          onChange={onToggle}
        />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-baseline gap-2 text-sm">
            <span className="flex-none font-medium text-fg-1">
              {check.name}
            </span>
            <span
              className="min-w-0 truncate font-mono text-xs text-fg-2"
              title={check.run}
            >
              {check.run}
            </span>
          </span>
          <span className="block text-xs text-fg-3">
            {added ? 'You already have this one.' : whyFound(check)}
          </span>
        </span>
        <span className="flex-none text-xs text-fg-3">
          {CHECK_TIME_LABELS[check.when]}
        </span>
      </label>
    </li>
  );
}

export function FindChecks({
  repo,
  current,
  onAdd,
  onClose,
}: {
  repo: Repo;
  current: RepoCheck[];
  onAdd: (checks: RepoCheck[]) => void;
  onClose: () => void;
}) {
  const [found, setFound] = useState<FoundChecks | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    let closed = false;
    api.findChecks(repo.id).then(
      (result) => {
        if (closed) return;
        setFound(result);
        setPicked(
          result.checks.filter(({ inCi }) => inCi).map(({ run }) => run),
        );
      },
      (error: Error) => {
        if (!closed) setProblem(error.message);
      },
    );
    return () => {
      closed = true;
    };
  }, [repo.id]);

  const isAdded = ({ run }: RepoCheck) =>
    current.some((check) => check.run === run);
  const chosen = (found?.checks ?? []).filter(
    (check) => picked.includes(check.run) && !isAdded(check),
  );
  const toggle = (run: string) =>
    setPicked((runs) =>
      runs.includes(run)
        ? runs.filter((entry) => entry !== run)
        : [...runs, run],
    );
  const add = () =>
    onAdd(chosen.map(({ name, run, when }) => ({ name, run, when })));

  return (
    <Dialog
      open
      width={DIALOG_WIDTH}
      onClose={onClose}
      title={
        found
          ? `Found ${counted(found.checks.length, 'check')} in ${repo.name}`
          : `Find checks in ${repo.name}`
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!chosen.length} onClick={add}>
            {chosen.length
              ? `Add ${counted(chosen.length, 'check')}`
              : 'Nothing picked'}
          </Button>
        </>
      }
    >
      {problem ? (
        <p role="alert" className="m-0 text-sm text-danger-text">
          Korev could not read this repository. {problem}
        </p>
      ) : null}
      {found ? (
        <div className="max-h-[50vh] overflow-y-auto">
          <p className="m-0 mb-3 text-sm text-fg-2">
            {found.read.length
              ? `Korev read ${listed(found.read, SHOWN_FILES)}. It ran nothing.`
              : 'Korev found no package.json, Makefile or GitHub workflow to read.'}
            {found.checks.length ? ' Pick the ones you want.' : ''}
          </p>
          {found.checks.length ? (
            <ul className="m-0 list-none rounded-md bg-surface p-0">
              {found.checks.map((check) => (
                <FoundRow
                  key={check.run}
                  check={check}
                  added={isAdded(check)}
                  picked={picked.includes(check.run)}
                  onToggle={() => toggle(check.run)}
                />
              ))}
            </ul>
          ) : null}
          {found.leftOut.length ? (
            <p className="mt-3 mb-0 text-xs text-fg-3">
              Left out, because they change or publish something:{' '}
              <span className="font-mono" title={found.leftOut.join('\n')}>
                {listed(found.leftOut, SHOWN_LEFT_OUT)}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}
      {found || problem ? null : (
        <p className="m-0 flex items-center gap-2 text-sm text-fg-2">
          <LoadingRing size={14} />
          Reading the files of this repository
        </p>
      )}
    </Dialog>
  );
}
