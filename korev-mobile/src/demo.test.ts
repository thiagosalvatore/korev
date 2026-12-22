import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyChatUpdate,
  type AppState,
  type ChatItem,
} from '../../korev-desktop/src/shared/model';
import { createSuggestionLoader } from '../../korev-desktop/src/shared/suggestions';
import { createDemoConnection } from './demo';
import type { Connection } from './connection';

const LONG_ENOUGH_MS = 60_000;

let connection: Connection;

function waitingQuestion(state: AppState) {
  const sessionId = state.waitingSessions[0];
  return { sessionId, workspace: workspaceOf(state, sessionId) };
}

function workspaceOf(state: AppState, sessionId: string) {
  return state.workspaces.find((workspace) =>
    workspace.sessions.some((session) => session.id === sessionId),
  )!;
}

async function followTranscript(sessionId: string) {
  let items: ChatItem[] = await connection.api.transcript(sessionId);
  connection.on('chat', (update) => {
    if (update.sessionId === sessionId) items = applyChatUpdate(items, update);
  });
  return () => items;
}

beforeEach(() => {
  vi.useFakeTimers();
  connection = createDemoConnection();
  connection.open();
});

afterEach(() => {
  connection.close();
  vi.useRealTimers();
});

describe('demo connection', () => {
  it('is online without a network', () => {
    expect(connection.status()).toEqual({ state: 'online', attempting: false });
  });

  it('sends check counts in its state and the full list on request', async () => {
    const state = await connection.api.getState();
    const [workspaceId, runtime] = Object.entries(state.runtime).find(
      ([, entry]) => entry.prs.some((pr) => pr.checkCounts?.success),
    )!;
    const pr = runtime.prs[0];
    const checks = await connection.api.prChecks(workspaceId, pr.url);
    expect(checks.length).toBeGreaterThan(pr.checks.length);
    expect(Object.values(pr.checkCounts!).reduce((a, b) => a + b)).toBe(
      checks.length,
    );
  });

  it('streams a reply to a message and then finishes', async () => {
    const state = await connection.api.getState();
    const session = state.workspaces.at(-1)!.sessions[0];
    const transcript = await followTranscript(session.id);
    await connection.api.send(session.id, {
      text: 'Add a dark mode toggle',
      agent: session.agent,
      model: session.model,
      effort: session.effort,
      planMode: false,
      fast: false,
    });
    expect((await connection.api.getState()).runningSessions).toContain(
      session.id,
    );

    await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS);

    const items = transcript();
    expect(items.at(-3)).toMatchObject({
      kind: 'user',
      text: 'Add a dark mode toggle',
    });
    expect(items.at(-2)?.kind).toBe('assistant');
    expect(items.at(-1)).toMatchObject({ kind: 'result', ok: true });
    expect((await connection.api.getState()).runningSessions).not.toContain(
      session.id,
    );
  });

  it('queues a message sent while the agent works until Send now', async () => {
    const state = await connection.api.getState();
    const session = state.workspaces.at(-1)!.sessions[0];
    const transcript = await followTranscript(session.id);
    const send = (text: string) =>
      connection.api.send(session.id, {
        text,
        agent: session.agent,
        model: session.model,
        effort: session.effort,
        planMode: false,
        fast: false,
      });
    await send('Add a dark mode toggle');
    await send('Also cover the settings page');
    const queued = transcript().find(
      (item) => item.kind === 'user' && item.queued,
    )!;
    expect(queued).toMatchObject({ text: 'Also cover the settings page' });

    await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS);
    await connection.api.sendQueuedNow(session.id, queued.id);

    expect(transcript().at(-1)).toMatchObject({
      id: queued.id,
      queued: false,
    });
  });

  it('reverts to before a sent message and hands its text back', async () => {
    const state = await connection.api.getState();
    const session = state.workspaces.at(-1)!.sessions[0];
    const transcript = await followTranscript(session.id);
    const before = transcript().length;
    await connection.api.send(session.id, {
      text: 'Add a dark mode toggle',
      agent: session.agent,
      model: session.model,
      effort: session.effort,
      planMode: false,
      fast: false,
    });
    await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS);
    const sent = transcript()[before];

    expect(await connection.api.revert(session.id, sent.id)).toEqual({
      ok: true,
      value: 'Add a dark mode toggle',
    });
    expect(transcript()).toHaveLength(before);
  });

  it('reviews a pull request waiting for review in one Ask chat', async () => {
    const inbox = await connection.api.pullRequestInbox();
    if (!inbox.ok) throw new Error(inbox.message);
    const waiting = inbox.value.find((pr) => pr.reason === 'review-requested')!;
    expect(inbox.value.some((pr) => pr.reason === 'authored')).toBe(true);

    const started = await connection.api.reviewPullRequest(
      waiting.repoId,
      waiting.number,
    );
    const again = await connection.api.reviewPullRequest(
      waiting.repoId,
      waiting.number,
    );

    if (!started.ok) throw new Error(started.message);
    const { askChats, runningSessions } = await connection.api.getState();
    const ask = askChats.find((entry) => entry.id === started.value.askChatId);
    expect(ask).toMatchObject({
      reviewOf: waiting.url,
      session: { title: `Review #${waiting.number} ${waiting.title}` },
    });
    expect(runningSessions).toContain(ask!.session.id);
    expect(again).toEqual(started);
  });

  it('stops waiting once the question is answered', async () => {
    const { sessionId } = waitingQuestion(await connection.api.getState());
    const question = (await connection.api.transcript(sessionId)).find(
      (item) => item.kind === 'permission' && item.status === 'pending',
    )!;

    await connection.api.respondPermission(sessionId, question.id, {
      allow: true,
      answers: { provider: 'Stripe' },
    });

    expect((await connection.api.getState()).waitingSessions).not.toContain(
      sessionId,
    );
  });

  it('merges the open pull request', async () => {
    const state = await connection.api.getState();
    const [workspaceId, runtime] = Object.entries(state.runtime).find(
      ([, entry]) => entry.prs.some((pr) => pr.state === 'OPEN'),
    )!;

    await connection.api.mergePr(workspaceId, runtime.prs[0].number);

    const merged = (await connection.api.getState()).runtime[workspaceId];
    expect(merged.prs[0].state).toBe('MERGED');
  });

  it('opens the files a finished turn changed', async () => {
    const state = await connection.api.getState();
    const turns = await Promise.all(
      state.workspaces.map(async (workspace) => ({
        workspace,
        items: await connection.api.transcript(workspace.sessions[0].id),
      })),
    );
    const found = turns.find(({ items }) =>
      items.some((item) => item.kind === 'result' && item.turn),
    )!;
    const result = found.items.findLast((item) => item.kind === 'result');
    if (result?.kind !== 'result' || !result.turn)
      throw new Error('The demo turn has no changes');

    const files = await connection.api.rangeChanges(
      found.workspace.id,
      result.turn.range,
    );

    expect(files).toEqual(result.turn.files);
    expect(files.length).toBeGreaterThan(0);
  });

  it('starts a review chat for the workspace changes', async () => {
    const workspace = (await connection.api.getState()).workspaces.at(-1)!;

    const started = await connection.api.startReview(workspace.id);

    if (!started.ok) throw new Error(started.message);
    const after = await connection.api.getState();
    const sessions = after.workspaces.find(
      (entry) => entry.id === workspace.id,
    )!.sessions;
    expect(sessions.at(-1)?.id).toBe(started.value);
    expect(after.runningSessions).toContain(started.value);
  });

  it('reads a changed file and says when a file is missing', async () => {
    const workspace = (await connection.api.getState()).workspaces.at(-1)!;
    const [change] = await connection.api.changes(workspace.id);

    const file = await connection.api.readFile(workspace.id, change.path);

    expect(file.kind).toBe('text');
    expect(await connection.api.readFile(workspace.id, 'nope.ts')).toEqual({
      kind: 'missing',
    });
  });

  it('suggests files, commands and pull requests in the composer', async () => {
    const inbox = await connection.api.pullRequestInbox();
    if (!inbox.ok) throw new Error(inbox.message);
    const pr = inbox.value[0];
    const workspace = (await connection.api.getState()).workspaces.find(
      (entry) => entry.repoId === pr.repoId,
    )!;
    const loader = createSuggestionLoader(connection.api, {
      workspaceId: workspace.id,
      repoId: workspace.repoId,
    });
    const inserts = async (text: string) =>
      (await loader.suggest(text, text.length))?.options.map(
        (option) => option.insert,
      );

    expect(await inserts('fix @login')).toContain('@src/auth/login.ts');
    expect(await inserts('/rev')).toContain('/review');
    expect(await inserts('see #')).toContain(`#${pr.number}`);
  });

  it('finds chats by what they say and by a pull request number', async () => {
    const byText = await connection.api.searchChats('trigram');
    const byPr = await connection.api.searchChats('#87');

    expect(byText.map((match) => match.sessionId)).toEqual([
      'demo-session-search',
    ]);
    expect(byPr[0]).toMatchObject({
      sessionId: 'demo-session-search',
      owner: { kind: 'workspace', id: 'demo-ws-search' },
    });
    expect(byPr[0].snippet).toContain('#87');
  });

  it('resumes the paused run and its interrupted task', async () => {
    const [run] = (await connection.api.getState()).runs;
    const interrupted = run.tasks.find(
      (task) => task.status === 'interrupted',
    )!;
    expect(run.paused).toBe(true);

    await connection.api.resumeRun(run.id);
    await connection.api.resumeTask(run.id, interrupted.id);

    const state = await connection.api.getState();
    const [resumed] = state.runs;
    expect(resumed.paused).toBe(false);
    expect(
      resumed.tasks.find((task) => task.id === interrupted.id)?.status,
    ).toBe('dispatched');
    expect(state.runningSessions).toEqual(
      expect.arrayContaining([run.coordinatorSessionId, interrupted.sessionId]),
    );
  });

  it('stops the agents of a mission that you pause', async () => {
    const connection = createDemoConnection();
    const { runningSessions, workspaces } = await connection.api.getState();
    const working = workspaces.find(({ sessions }) =>
      sessions.some(({ id }) => runningSessions.includes(id)),
    )!;

    await connection.api.pauseMission(working.id);

    const paused = await connection.api.getState();
    expect(paused.runningSessions).not.toContain(working.sessions[0].id);
  });

  it('runs an automation in a new Ask chat and deletes it with its runs', async () => {
    const created = await connection.api.createAutomation({
      name: 'Nightly',
      prompt: 'Look for flaky tests.',
      schedule: { kind: 'times', times: ['02:00'], days: [1] },
      repoIds: [],
      enabled: true,
    });

    const started = await connection.api.runAutomation(created.id);
    const again = await connection.api.runAutomation(created.id);

    if (!started.ok) throw new Error(started.message);
    const state = await connection.api.getState();
    const ask = state.askChats.find((entry) => entry.id === started.value)!;
    expect(ask.automationRun?.automationId).toBe(created.id);
    expect(state.runningSessions).toContain(ask.session.id);
    expect(
      state.automations.find((entry) => entry.id === created.id)?.lastRunAt,
    ).not.toBeNull();
    expect(again.ok).toBe(false);

    await connection.api.deleteAutomation(created.id);

    const after = await connection.api.getState();
    expect(after.automations.some((entry) => entry.id === created.id)).toBe(
      false,
    );
    expect(after.askChats.some((entry) => entry.id === ask.id)).toBe(false);
  });

  it('unarchives a workspace and deletes only archived ones', async () => {
    const state = await connection.api.getState();
    const archived = state.workspaces.find((entry) => entry.archivedAt)!;
    const active = state.workspaces.find((entry) => !entry.archivedAt)!;

    await connection.api.deleteWorkspace(active.id);
    await connection.api.restoreWorkspace(archived.id);
    const restored = await connection.api.getState();
    expect(restored.workspaces.map((entry) => entry.id)).toContain(active.id);
    expect(
      restored.workspaces.find((entry) => entry.id === archived.id)?.archivedAt,
    ).toBeNull();

    await connection.api.archiveWorkspace(archived.id);
    await connection.api.deleteWorkspace(archived.id);
    expect(
      (await connection.api.getState()).workspaces.map((entry) => entry.id),
    ).not.toContain(archived.id);
  });

  it('renames a workspace and changes its target branch', async () => {
    const [workspace] = (await connection.api.getState()).workspaces;
    const [, branch] = await connection.api.listBranches(workspace.repoId);

    await connection.api.renameWorkspace(workspace.id, ' Sign-in redirect ');
    await connection.api.setBaseBranch(workspace.id, branch);

    const [renamed] = (await connection.api.getState()).workspaces;
    expect(renamed).toMatchObject({
      label: 'Sign-in redirect',
      baseBranch: branch,
    });
  });

  it('creates, renames and deletes a workspace folder', async () => {
    const [workspace] = (await connection.api.getState()).workspaces;
    const folder = await connection.api.createWorkspaceFolder(
      workspace.repoId,
      ' Auth ',
    );
    await connection.api.moveWorkspace(workspace.id, folder.id);
    await connection.api.renameWorkspaceFolder(folder.id, 'Sign-in');

    const moved = await connection.api.getState();
    expect(moved.workspaceFolders).toContainEqual({
      ...folder,
      name: 'Sign-in',
    });
    expect(moved.workspaces[0].folderId).toBe(folder.id);

    await connection.api.deleteWorkspaceFolder(folder.id);
    const deleted = await connection.api.getState();
    expect(deleted.workspaceFolders.map((entry) => entry.id)).not.toContain(
      folder.id,
    );
    expect(deleted.workspaces[0].folderId).toBeNull();
  });

  it('starts linked workspaces from an Ask chat', async () => {
    const [ask] = (await connection.api.getState()).askChats;
    const started = await connection.api.startFromAsk(ask.id);

    if (!started.ok) throw new Error(started.message);
    expect(started.value.map((workspace) => workspace.repoId)).toEqual(
      ask.repoIds,
    );
    const { workspaces } = await connection.api.getState();
    const groups = new Set(
      workspaces
        .filter((workspace) =>
          started.value.some((entry) => entry.id === workspace.id),
        )
        .map((workspace) => workspace.groupId),
    );
    expect(groups.size).toBe(1);
    expect([...groups][0]).not.toBeNull();
  });

  it('opens a pull request on another branch as its own workspace', async () => {
    const state = await connection.api.getState();
    const [originId, runtime] = Object.entries(state.runtime).find(
      ([, entry]) => entry.prs.length > 1,
    )!;
    const pr = runtime.prs[1];

    const opened = await connection.api.openPrAsWorkspace(originId, pr.number);

    if (!opened.ok) throw new Error(opened.message);
    expect(opened.value.branch).toBe(pr.headRefName);
    const after = await connection.api.getState();
    expect(after.runtime[opened.value.id].prs).toEqual([pr]);
    expect(after.runtime[originId].prs).not.toContainEqual(pr);
  });
});
