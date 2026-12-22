import { expect, it } from 'vitest';
import type { ChatItem, ChatSession, Workspace } from '../shared/model';
import { addTurnCost } from './turn-cost';

function setup(session: Partial<ChatSession> = {}) {
  const workspace = {} as Workspace;
  const chat = {
    agent: 'claude',
    agentSessionId: null,
    ...session,
  } as ChatSession;
  const items: ChatItem[] = [];
  const turn = (costUsd: number | null | 'stopped', agentSessionId = 'one') => {
    const resumedId = chat.agentSessionId;
    chat.agentSessionId = agentSessionId;
    const result =
      costUsd === 'stopped'
        ? null
        : ({
            id: `result-${items.length}`,
            kind: 'result',
            costUsd,
          } as Extract<ChatItem, { kind: 'result' }>);
    if (result) items.push(result);
    addTurnCost(workspace, items, { session: chat, result, resumedId });
    return [workspace.costUsd, Boolean(workspace.costIsPartial)];
  };
  return { chat, items, turn };
}

it('adds only the increase of the total that Claude reports for a chat', () => {
  const { turn } = setup();
  expect(turn(2.5)).toEqual([2.5, false]);
  expect(turn(4)).toEqual([4, false]);
});

it('adds what each turn of OpenCode costs', () => {
  const { turn } = setup({ agent: 'opencode' });
  turn(2);
  expect(turn(3)).toEqual([5, false]);
});

it('starts from zero in a new Claude chat, also when its first turn was stopped', () => {
  const { chat, turn } = setup();
  turn(4);
  chat.agentSessionId = null;
  expect(turn('stopped', 'two')).toEqual([4, true]);
  expect(turn(5, 'two')).toEqual([9, true]);
});

it('does not count the turns from before Korev kept the total', () => {
  const { items, turn } = setup({ agentSessionId: 'one' });
  items.push({ id: 'old', kind: 'result', costUsd: 10 } as ChatItem);
  expect(turn(12)).toEqual([2, false]);
});
