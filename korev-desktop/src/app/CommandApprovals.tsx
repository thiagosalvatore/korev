import { useEffect, useState } from 'react';
import { Badge, Button, Dialog, Toast } from '../design-system';
import type {
  AppState,
  CommandApproval,
  CommandToApprove,
} from '../shared/model';
import { api } from './bridge';
import { setUi, useUi } from './ui-store';

const READING_TIME_MS = 700;

interface WaitingApproval {
  approval: CommandApproval;
  repoName: string;
  putOff: boolean;
}

function useApproval(state: AppState): WaitingApproval | null {
  const later = useUi((ui) => ui.approvalsLater);
  const approvals = state.commandApprovals ?? [];
  const approval =
    approvals.find(({ id }) => !later.includes(id)) ?? approvals[0];
  if (!approval) return null;
  const repo = state.repos.find(({ id }) => id === approval.repoId);
  return {
    approval,
    repoName: repo?.name ?? '',
    putOff: later.includes(approval.id),
  };
}

function useReadingTime() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setOver(true), READING_TIME_MS);
    return () => clearTimeout(timer);
  }, []);
  return over;
}

function CommandRow({ command }: { command: CommandToApprove }) {
  return (
    <li>
      <div className="mb-1 flex items-center gap-2 text-xs font-medium text-fg-2">
        {command.name}
        {command.changed ? <Badge tone="warning">Changed</Badge> : null}
      </div>
      <pre className="m-0 rounded-md border border-border-1 bg-inset p-2 font-mono text-xs break-words whitespace-pre-wrap text-fg-1">
        {command.value}
      </pre>
    </li>
  );
}

export function CommandApprovalDialog({ state }: { state: AppState }) {
  const waiting = useApproval(state);
  if (!waiting || waiting.putOff) return null;
  return <ApprovalQuestion key={waiting.approval.id} {...waiting} />;
}

function ApprovalQuestion({ approval, repoName }: WaitingApproval) {
  const canAnswer = useReadingTime();
  const decideLater = () =>
    setUi(({ approvalsLater }) => ({
      approvalsLater: [...approvalsLater, approval.id],
    }));
  const answer = (allow: boolean) =>
    api.answerCommands(
      approval.repoId,
      approval.commands.map(({ id }) => id),
      allow,
    );
  return (
    <Dialog
      open
      onClose={decideLater}
      width={560}
      title={`${repoName} wants to run commands on your Mac`}
      description="They come from files in the repository and run with your access. Korev asks again only when one of them changes."
      footer={
        <>
          <Button variant="ghost" autoFocus onClick={decideLater}>
            Decide later
          </Button>
          <Button
            variant="secondary"
            disabled={!canAnswer}
            onClick={() => answer(false)}
          >
            Don't run
          </Button>
          <Button
            variant="primary"
            disabled={!canAnswer}
            onClick={() => answer(true)}
          >
            Allow and run
          </Button>
        </>
      }
    >
      <ul className="m-0 flex max-h-[44vh] list-none flex-col gap-3 overflow-y-auto p-0">
        {approval.commands.map((command) => (
          <CommandRow key={command.id} command={command} />
        ))}
      </ul>
    </Dialog>
  );
}

export function CommandsWaiting({ state }: { state: AppState }) {
  const waiting = useApproval(state);
  if (!waiting?.putOff) return null;
  return (
    <Toast
      tone="warning"
      icon="shield"
      title={`${waiting.repoName} waits for you`}
      description="It wants to run commands on your Mac"
      action={
        <Button
          size="sm"
          variant="secondary"
          onClick={() => setUi({ approvalsLater: [] })}
        >
          Review
        </Button>
      }
    />
  );
}
