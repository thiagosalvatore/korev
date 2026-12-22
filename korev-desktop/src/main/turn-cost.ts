import type { AgentKind, ChatItem, Workspace } from '../shared/model';
import { AGENTS } from './agents';

type ResultItem = Extract<ChatItem, { kind: 'result' }>;

export interface EndedTurn {
  agent: AgentKind;
  result: ResultItem | null;
  resumed: boolean;
}

function totalBefore(items: ChatItem[], result: ResultItem): number {
  const earlier = items.findLast(
    (item) =>
      item.kind === 'result' && item.id !== result.id && item.costUsd !== null,
  );
  return earlier?.kind === 'result' ? (earlier.costUsd ?? 0) : 0;
}

function costOf(items: ChatItem[], { agent, result, resumed }: EndedTurn) {
  if (!result?.costUsd) return 0;
  const reportsTotal = AGENTS[agent].reportedCost === 'chat-total';
  const before = reportsTotal && resumed ? totalBefore(items, result) : 0;
  return before > result.costUsd ? result.costUsd : result.costUsd - before;
}

export function addTurnCost(
  workspace: Workspace,
  items: ChatItem[],
  turn: EndedTurn,
) {
  workspace.costUsd = (workspace.costUsd ?? 0) + costOf(items, turn);
  if (AGENTS[turn.agent].reportedCost === 'none')
    workspace.costIsPartial = true;
}
