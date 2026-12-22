import type { ChatItem, ChatSession, Workspace } from '../shared/model';
import { AGENTS } from './agents';

type ResultItem = Extract<ChatItem, { kind: 'result' }>;

export interface EndedTurn {
  session: ChatSession;
  result: ResultItem | null;
  resumedId: string | null;
}

function totalInTranscript(items: ChatItem[], result: ResultItem): number {
  const earlier = items.findLast(
    (item) =>
      item.kind === 'result' && item.id !== result.id && item.costUsd !== null,
  );
  return earlier?.kind === 'result' ? (earlier.costUsd ?? 0) : 0;
}

function totalBefore(
  items: ChatItem[],
  { session, resumedId }: EndedTurn,
  result: ResultItem,
): number {
  if (!AGENTS[session.agent].reportsChatTotal || !resumedId) return 0;
  const { reportedCost } = session;
  if (!reportedCost) return totalInTranscript(items, result);
  return reportedCost.agentSessionId === resumedId ? reportedCost.total : 0;
}

export function addTurnCost(
  workspace: Workspace,
  items: ChatItem[],
  turn: EndedTurn,
) {
  const { session, result } = turn;
  workspace.costUsd ??= 0;
  if (!result || result.costUsd === null) {
    workspace.costIsPartial = true;
    return;
  }
  const total = result.costUsd;
  const before = totalBefore(items, turn, result);
  workspace.costUsd += before > total ? total : total - before;
  if (session.agentSessionId)
    session.reportedCost = { agentSessionId: session.agentSessionId, total };
}
