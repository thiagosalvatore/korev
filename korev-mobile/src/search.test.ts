import { describe, expect, it } from 'vitest';
import type { AppState } from '../../korev-desktop/src/shared/model';
import { demoWorld } from './demoContent';
import { chatResults, searchWorkspaces } from './search';

const state = demoWorld(Date.now()).state;

function archived(state: AppState, workspaceId: string): AppState {
  return {
    ...state,
    workspaces: state.workspaces.map((workspace) =>
      workspace.id === workspaceId
        ? { ...workspace, archivedAt: new Date().toISOString() }
        : workspace,
    ),
  };
}

describe('searchWorkspaces', () => {
  it('finds the workspace that tracks a pull request by its number', () => {
    const [first] = searchWorkspaces(state, '#87');
    expect(first.workspace.id).toBe('demo-ws-search');
    expect(first.detail).toContain('#87');
  });

  it('leaves out archived workspaces', () => {
    expect(
      searchWorkspaces(archived(state, 'demo-ws-search'), '#87').map(
        (result) => result.workspace.id,
      ),
    ).not.toContain('demo-ws-search');
  });
});

describe('chatResults', () => {
  it('opens workspace chats in their workspace and Ask chats in Ask', () => {
    const ask = state.askChats[0];
    expect(
      chatResults(state, [
        {
          sessionId: 'demo-session-search',
          owner: { kind: 'workspace', id: 'demo-ws-search' },
          title: 'Speed up search',
          snippet: 'I opened #87.',
        },
        {
          sessionId: ask.session.id,
          owner: { kind: 'ask', id: ask.id },
          title: ask.session.title,
          snippet: 'login',
        },
      ]).map((result) => result.open),
    ).toEqual([
      { kind: 'workspace', workspaceId: 'demo-ws-search' },
      { kind: 'ask', askChatId: ask.id },
    ]);
  });

  it('drops chats of archived workspaces, which the phone cannot open', () => {
    expect(
      chatResults(archived(state, 'demo-ws-search'), [
        {
          sessionId: 'demo-session-search',
          owner: { kind: 'workspace', id: 'demo-ws-search' },
          title: 'Speed up search',
          snippet: 'I opened #87.',
        },
      ]),
    ).toEqual([]);
  });
});
