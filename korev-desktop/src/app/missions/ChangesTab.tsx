import { useEffect, useState } from 'react';
import { Button, cn } from '../../design-system';
import type { AppState, Workspace } from '../../shared/model';
import { explainWorkspace, reviewChanges, sendDiffComments } from '../actions';
import { DiffView } from '../diff/DiffView';
import { AllFiles } from '../GitPanel';
import type { DiffTab } from '../ui-store';
import { TargetBranch } from '../WorkspaceHeader';

const LISTS = [
  { id: 'changed', label: 'Changed' },
  { id: 'all', label: 'All files' },
] as const;

const NO_FILE: DiffTab = { kind: 'diff', file: null };

type FileList = (typeof LISTS)[number]['id'];

export function ChangesTab({
  state,
  workspace,
  diffTab = NO_FILE,
}: {
  state: AppState;
  workspace: Workspace;
  diffTab?: DiffTab;
}) {
  const [list, setList] = useState<FileList>('changed');
  const stats = state.runtime[workspace.id]?.stats;
  const unchanged = !stats?.additions && !stats?.deletions;
  useEffect(() => setList('changed'), [diffTab]);
  return (
    <div className="flex min-h-0 flex-1 flex-col [--changed-files-width:13rem]">
      <div className="flex h-10 flex-none items-center gap-1 border-b border-border-1 px-3">
        {LISTS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={list === id}
            className={cn(
              'h-6 flex-none cursor-pointer rounded-sm border-0 bg-transparent px-2 text-xs text-fg-3 hover:text-fg-1',
              list === id && 'bg-active text-fg-1',
            )}
            onClick={() => setList(id)}
          >
            {label}
          </button>
        ))}
        <TargetBranch workspace={workspace} />
        <span className="flex-1" />
        <Button
          size="sm"
          variant="ghost"
          icon="scan-search"
          disabled={unchanged}
          onClick={() => reviewChanges(state, workspace)}
        >
          Review with an agent
        </Button>
        <Button
          size="sm"
          variant="ghost"
          icon="book-open-text"
          disabled={unchanged}
          onClick={() => explainWorkspace(state, workspace)}
        >
          Explain
        </Button>
      </div>
      {list === 'all' ? (
        <AllFiles workspace={workspace} />
      ) : (
        <DiffView
          state={state}
          workspace={workspace}
          tab={diffTab}
          onSendComments={() => void sendDiffComments(state, workspace)}
        />
      )}
    </div>
  );
}
