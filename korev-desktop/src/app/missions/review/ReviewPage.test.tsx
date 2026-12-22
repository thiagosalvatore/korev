import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  changedFiles,
  missionPatch,
  type Explainer,
} from '../../../shared/explainer';
import { missions } from '../../../shared/missions';
import type { AppState } from '../../../shared/model';
import {
  getUi,
  resetUiForTests,
  setUi,
  updateWorkspaceUi,
} from '../../ui-store';
import { ReviewPage } from './ReviewPage';

const patchOf = (line: string) =>
  `diff --git a/index.ts b/index.ts\n--- a/index.ts\n+++ b/index.ts\n@@ -1 +1,2 @@\n a\n+${line}`;

const PATCH = missionPatch([
  { title: 'acme-api: Endpoint', patch: patchOf('const endpoint = 1;') },
  { title: 'acme-web: Menu', patch: patchOf('const menu = 1;') },
]);

const EXPLAINER = {
  ref: {
    target: { kind: 'mission', missionId: 'api-lane' },
    title: 'Export',
    revision: 'one',
    status: 'ready',
    parts: [
      { workspaceId: 'api-lane', repoId: 'api', title: 'acme-api: Endpoint' },
      { workspaceId: 'web-lane', repoId: 'web', title: 'acme-web: Menu' },
    ],
  },
  latestRevision: 'one',
  patch: PATCH,
  content: {
    headline: 'Invoices can be exported.',
    summary: 'A summary.',
    before: '',
    after: '',
    flow: [],
    questions: [],
    routine: [],
    glossary: [],
    risks: [
      {
        level: 'high',
        title: 'Only admins',
        explanation: 'Check the guard.',
        file: 'index.ts',
        part: 1,
      },
      { level: 'low', title: 'Old exports', explanation: 'They stay.' },
    ],
    tour: [
      {
        title: 'The API streams',
        explanation: 'It reads pages.',
        why: '',
        changes: [{ file: 'index.ts', startLine: 2 }],
        part: 1,
      },
      {
        title: 'The menu',
        explanation: 'It opens.',
        why: '',
        changes: [{ file: 'index.ts', startLine: 2 }],
        part: 2,
      },
    ],
  },
} as unknown as Explainer;

const answers: Record<string, (...args: string[]) => unknown> = {
  changes: () => [
    { path: 'index.ts', status: 'M', additions: 1, deletions: 0 },
  ],
  fileDiff: (workspaceId) =>
    changedFiles(PATCH)[workspaceId === 'api-lane' ? 0 : 1].patch,
  explainer: () => explainer,
  startExplainer: () => ({ ok: true, value: {} }),
  send: () => ({ ok: true, value: undefined }),
};

const call = vi.fn(async (method: string, args: string[]) =>
  method in answers ? answers[method](...args) : null,
);

function lane(id: string, repoId: string, day: number) {
  return {
    id,
    repoId,
    name: id,
    label: null,
    branch: id,
    createdAt: `2026-01-0${day}`,
    groupId: 'mission',
    archivedAt: null,
    prs: [],
    prProblemsDismissed: [],
    sessions: [{ id: `${id}-chat`, agent: 'claude', model: 'opus' }],
  };
}

function app(explained: boolean): AppState {
  return {
    repos: [
      { id: 'api', name: 'acme-api' },
      { id: 'web', name: 'acme-web' },
    ],
    workspaces: [lane('api-lane', 'api', 1), lane('web-lane', 'web', 2)],
    askChats: explained
      ? [{ id: 'ask', session: { id: 'explain', explainer: EXPLAINER.ref } }]
      : [],
    runs: [],
    unattendedQueue: [],
    runningSessions: [],
    waitingSessions: [],
    settings: { briefingFocus: '', briefingLanguage: '' },
    runtime: {
      'api-lane': { status: 'idle', prs: [] },
      'web-lane': { status: 'idle', prs: [] },
    },
  } as unknown as AppState;
}

let explainer = EXPLAINER;

function open(explained: boolean, patch: Partial<AppState> = {}) {
  const state = { ...app(explained), ...patch };
  render(<ReviewPage state={state} mission={missions(state)[0]} />);
}

const click = (name: string | RegExp) =>
  fireEvent.click(screen.getByRole('button', { name }));

function comment(body: string) {
  click('2');
  fireEvent.change(screen.getByRole('textbox', { name: 'Comment' }), {
    target: { value: body },
  });
  click('Add comment');
}

const sent = () => call.mock.calls.filter(([method]) => method === 'send');

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  call.mockClear();
  explainer = EXPLAINER;
  resetUiForTests();
});

it('shows the files of every repository at once, without an agent', async () => {
  open(false);
  const files = await screen.findAllByRole('button', { name: 'index.ts' });
  expect(files).toHaveLength(2);
  await screen.findByText(/endpoint/);

  fireEvent.click(files[1]);
  await screen.findByText(/menu/);
  expect(call).not.toHaveBeenCalledWith('startExplainer', expect.anything());

  fireEvent.click(screen.getByRole('tab', { name: 'By step' }));
  click('Explain this change');
  expect(call).toHaveBeenCalledWith('startExplainer', [
    { kind: 'mission', missionId: 'api-lane' },
  ]);
});

it('sends the comments on a step to the agent of its repository', async () => {
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: /The menu/ }));
  comment('Close it on Escape');
  click('Send 1 comment to acme-web');
  click('Send 1 comment to acme-web');

  await waitFor(() => expect(sent()).toHaveLength(1));
  const [, [sessionId, options]] = sent()[0] as unknown as [
    string,
    [string, { text: string }],
  ];
  expect(sessionId).toBe('web-lane-chat');
  expect(options.text).toContain('index.ts:2 `const menu = 1;`');
  expect(options.text).toContain('Close it on Escape');
  await waitFor(() =>
    expect(getUi().workspaces['web-lane'].comments).toEqual([]),
  );
});

it('keeps the comments when the agent does not get them', async () => {
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: /The API/ }));
  comment('Wrong guard');
  call.mockResolvedValueOnce({ ok: false, message: 'No' });
  click('Send 1 comment to acme-api');
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(getUi().workspaces['api-lane'].comments).toHaveLength(1);
});

it('does not answer a question of the agent with the comments', async () => {
  open(true, { waitingSessions: ['web-lane-chat'] });
  fireEvent.click(await screen.findByRole('button', { name: /The menu/ }));
  comment('Close it on Escape');
  click('Answer the agent before you send');
  expect(sent()).toHaveLength(0);
  expect(getUi().missionPage).toMatchObject({
    kind: 'mission',
    id: 'web-lane',
  });
});

it('opens the chat when the agent that explains waits for an answer', async () => {
  setUi({ newUi: true });
  open(true, { waitingSessions: ['explain'] });
  click('Open the chat');
  expect(getUi().missionPage).toMatchObject({ kind: 'mission', id: 'ask' });
  expect(getUi().explainers.explain.mode).toBe('chat');
});

it('takes no comments on the files of an archived workspace', async () => {
  const [api, web] = app(true).workspaces;
  open(true, {
    workspaces: [api, { ...web, archivedAt: '2026-01-03' }],
  });
  fireEvent.click(await screen.findByRole('button', { name: /The menu/ }));
  await screen.findByText('Archived. Reopen it to comment.');
  expect(screen.queryByTitle('Comment on this line')).toBeNull();
});

it('shows the files that Korev can read when one repository fails', async () => {
  call.mockImplementationOnce(async () => {
    throw new Error('no worktree');
  });
  open(false);
  const files = await screen.findAllByRole('button', { name: 'index.ts' });
  expect(files).toHaveLength(1);
  expect(screen.getByRole('alert').textContent).toContain('acme-api');
});

it('sends comments to the agent that writes, not to the one that reviews', async () => {
  const [api, web] = app(true).workspaces;
  const [chat] = web.sessions;
  const reviewer = { ...chat, id: 'review-chat', role: 'reviewer' };
  updateWorkspaceUi('web-lane', () => ({ activeKey: 'chat:review-chat' }));
  open(true, {
    workspaces: [api, { ...web, sessions: [chat, reviewer] }],
  });
  fireEvent.click(await screen.findByRole('button', { name: /The menu/ }));
  comment('Close it on Escape');
  click('Send 1 comment to acme-web');
  await waitFor(() => expect(sent()).toHaveLength(1));
  expect(sent()[0][1][0]).toBe('web-lane-chat');
});

it('takes no comments on lines that moved since the explanation', async () => {
  explainer = { ...EXPLAINER, latestRevision: 'two' };
  open(true);
  fireEvent.click(await screen.findByRole('button', { name: /The menu/ }));
  await screen.findByText('The code changed. Comment by file instead.');
  expect(screen.queryByTitle('Comment on this line')).toBeNull();
});

it('walks through every step, and shows what to look at closely in its step', async () => {
  open(true);
  await screen.findByText('Invoices can be exported.');
  expect(screen.getByText('Old exports')).toBeTruthy();
  click('Start with step 1');
  expect(screen.getByText('Look closely: Only admins')).toBeTruthy();
  expect(screen.getByText('0 of 2 understood')).toBeTruthy();

  click('I understand, next');
  expect(screen.queryByText('Look closely: Only admins')).toBeNull();
  click('I understand this');
  expect(screen.getByText('2 of 2 understood')).toBeTruthy();
});
