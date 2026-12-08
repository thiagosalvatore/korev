import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../shared/model';
import { AskPage } from './AskPage';
import { getUi, resetUiForTests } from './ui-store';

const ask = {
  id: 'a1',
  repoIds: [],
  session: { id: 'as1', title: 'What is a monad?', agent: 'claude' },
  createdAt: '2026-01-01T00:00:00Z',
  lastMessageAt: '2026-01-01T00:00:00Z',
};

const responses: Record<string, unknown> = {
  createAskChat: ask,
  send: { ok: true, value: undefined },
};

const state = {
  repos: [],
  workspaces: [],
  askChats: [ask],
  agents: [],
  runs: [],
  runningSessions: [],
  waitingSessions: [],
  runtime: {},
  planLimits: {},
  settings: {
    snippets: [],
    loadout: [],
    claudeAccounts: [],
    defaultAgent: 'claude',
    defaultModels: { claude: 'sonnet' },
    defaultEffort: { claude: 'high' },
  },
} as unknown as AppState;

afterEach(() => {
  cleanup();
  resetUiForTests();
});

beforeEach(() => {
  window.korev = {
    call: vi.fn(async (method: string) => responses[method] ?? null),
    on: () => () => {},
  } as unknown as Window['korev'];
});

describe('AskPage', () => {
  it('asks a question without a repository', async () => {
    render(<AskPage state={state} askChatId={null} repoIds={[]} />);

    const message = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(message, { target: { value: 'What is a monad?' } });
    fireEvent.keyDown(message, { key: 'Enter' });

    await waitFor(() =>
      expect(window.korev.call).toHaveBeenCalledWith('createAskChat', [[]]),
    );
  });

  it('starts with no repository chosen', () => {
    render(
      <AskPage
        state={{ ...state, repos: [{ id: 'r1', name: 'korev' }] } as AppState}
        askChatId={null}
        repoIds={[]}
      />,
    );

    expect(
      screen.getByRole('button', { name: 'Repositories' }).textContent,
    ).toBe('Choose repositories');
  });

  it('has no Start workspace for an Ask chat without a repository', () => {
    render(<AskPage state={state} askChatId="a1" repoIds={[]} />);

    expect(screen.getByText('No repository · read-only')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Start workspace' }),
    ).toBeNull();
  });

  it('opens the reviewed pull request from the header of a review chat', () => {
    const prUrl = 'https://github.com/acme/korev/pull/42';
    const review = { ...ask, reviewOf: prUrl };
    render(
      <AskPage
        state={{ ...state, askChats: [review] } as unknown as AppState}
        askChatId="a1"
        repoIds={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '#42' }));

    expect(window.korev.call).toHaveBeenCalledWith('openExternal', [prUrl]);
  });

  it('explains the reviewed pull request inside the review chat', async () => {
    const prUrl = 'https://github.com/acme/korev/pull/42';
    const review = { ...ask, repoIds: ['r1'], reviewOf: prUrl };
    const explainer = {
      ...ask,
      id: 'a2',
      repoIds: ['r1'],
      session: {
        id: 'as2',
        title: '#42 Add docs',
        agent: 'claude',
        explainer: {
          target: { kind: 'pr', repoId: 'r1', number: 42 },
          title: 'Add docs',
          url: prUrl,
          revision: 'abc',
          status: 'writing',
        },
      },
    };
    responses.startExplainer = {
      ok: true,
      value: { sessionId: 'as2', askChatId: 'a2' },
    };
    responses.explainer = {
      ref: explainer.session.explainer,
      content: null,
      patch: '',
      latestRevision: 'abc',
    };
    const { rerender } = render(
      <AskPage
        state={{ ...state, askChats: [review] } as unknown as AppState}
        askChatId="a1"
        repoIds={[]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Explain' }));
    rerender(
      <AskPage
        state={
          { ...state, askChats: [review, explainer] } as unknown as AppState
        }
        askChatId="a1"
        repoIds={[]}
      />,
    );

    expect(
      await screen.findByText('Writing an explanation of Add docs'),
    ).toBeTruthy();
    expect(getUi().page).not.toMatchObject({ askChatId: 'a2' });
  });
});
