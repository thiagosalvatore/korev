import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ASK_FOR_BETTER_TEST,
  FAILS_WITHOUT_FIX,
  PASSES_WITHOUT_FIX,
} from '../../../shared/bug-fix';
import type { Mission } from '../../../shared/missions';
import type {
  AppState,
  CheckRun,
  OrchestrationTask,
  Repo,
  WorkflowState,
  Workspace,
} from '../../../shared/model';
import type { RepoSettingsView } from '../../../shared/repo-settings';
import { defaultSettings } from '../../../shared/settings-registry';
import { autoTeam, type Team } from '../../../shared/teams';
import { MissionChecks } from './MissionChecks';

const SETTINGS = defaultSettings('/home');
const REPO = { id: 'web', name: 'acme-web' } as Repo;
const VIEW = {
  checks: [
    { name: 'types', run: 'tsc', when: 'each-task' },
    { name: 'tests', run: 'npm test', when: 'each-task' },
    { name: 'e2e', run: 'npm run e2e', when: 'before-pr' },
  ],
  sources: { agentReview: 'default' },
} as RepoSettingsView;

function run(name: string, command: string, state: CheckRun['state']) {
  return { id: `run-${name}`, name, command, when: 'each-task', state };
}

function show(
  checkRuns: unknown[],
  workflow: Partial<WorkflowState> | undefined,
  runningSessions: string[] = [],
  teamCopy: Team = autoTeam(SETTINGS),
  tasks: Partial<OrchestrationTask>[] = [],
) {
  const workspace = {
    id: 'ws',
    repoId: 'web',
    createdAt: '2026-12-22',
    teamCopy,
    sessions: [
      { id: 'builder', agent: 'claude', model: '' },
      { id: 'review', agent: 'codex', model: 'gpt-5.5' },
    ],
    checkRuns,
    workflow: workflow && { reviewSessionId: null, reason: null, ...workflow },
  } as unknown as Workspace;
  const state = {
    repos: [REPO],
    workspaces: [workspace],
    runs: [{ tasks }],
    agents: [],
    settings: SETTINGS,
    runningSessions,
  } as unknown as AppState;
  render(
    <MissionChecks
      state={state}
      mission={{ id: 'ws' } as Mission}
      workspace={workspace}
    />,
  );
}

beforeEach(() => {
  window.korev = {
    call: vi.fn(async (method: string) => {
      if (method === 'repoConfig') return VIEW;
      if (method === 'checkOutput') return '1 failed, 38 passed';
      return { ok: true, value: undefined };
    }),
    on: () => () => {},
  } as unknown as Window['korev'];
});
afterEach(cleanup);

const row = (name: string) =>
  screen.getByText(name).closest('div')?.textContent;

describe('the checks of a mission', () => {
  it('says when each check runs before anything ran', async () => {
    show([], undefined, ['builder']);
    await screen.findByText('types');
    expect(row('tests')).toBe('testsruns when the agent is done');
    expect(row('e2e')).toBe('e2eruns before the PR');
    expect(screen.getByText(/after the checks pass/)).toBeTruthy();
  });

  it('shows the output and the attempt while the agent fixes a check', async () => {
    show(
      [run('types', 'tsc', 'passed'), run('tests', 'npm test', 'failed')],
      { stage: 'fixing', round: 0, checkFixes: 2 },
      ['builder'],
    );
    expect(await screen.findByText('1 failed, 38 passed')).toBeTruthy();
    expect(row('types')).toBe('typespassed');
    expect(screen.getByText(/attempt 2 of 3/)).toBeTruthy();
    expect(screen.queryByText('Send back to the agent')).toBeNull();
  });

  it('sends a check that still fails back to the agent', async () => {
    show([run('tests', 'npm test', 'failed')], {
      stage: 'idle',
      round: 0,
      reason: { code: 'check-failed', detail: 'npm test', fixes: 3 },
    });
    fireEvent.click(await screen.findByText('Send back to the agent'));
    expect(screen.getByText(/still fail after 3 attempts/)).toBeTruthy();
    expect(window.korev.call).toHaveBeenCalledWith('sendFailedChecks', ['ws']);
  });

  it('names the reviewer that found nothing', async () => {
    show([run('tests', 'npm test', 'passed')], {
      stage: 'idle',
      round: 1,
      reviewSessionId: 'review',
      reason: { code: 'clean' },
    });
    expect(
      await screen.findByText(
        'gpt-5.5 read the change and found nothing that must be fixed.',
      ),
    ).toBeTruthy();
  });

  it('only warns about a test that passes without the fix, and asks for a better one', async () => {
    show([run(PASSES_WITHOUT_FIX, 'npm test', 'warned')], undefined);
    expect(await screen.findByText(/you can still merge/)).toBeTruthy();
    expect(screen.queryByText('Send back to the agent')).toBeNull();
    fireEvent.click(screen.getByText('Ask for a better test'));
    expect(window.korev.call).toHaveBeenCalledWith('send', [
      'builder',
      expect.objectContaining({ text: ASK_FOR_BETTER_TEST, agent: 'claude' }),
    ]);
  });

  it('says why it could not tell if the test finds the bug', async () => {
    show([run(FAILS_WITHOUT_FIX, 'npm test', 'cancelled')], undefined);
    expect(await screen.findByText('1 failed, 38 passed')).toBeTruthy();
    expect(row(FAILS_WITHOUT_FIX)).toBe(`${FAILS_WITHOUT_FIX}could not tell`);
  });

  it('shows what the plan asks of this task', async () => {
    const doneWhen = ['Every invoice is exported'];
    show([], undefined, [], autoTeam(SETTINGS), [
      { workspaceId: 'other', status: 'completed', doneWhen: ['Not this one'] },
      { workspaceId: 'ws', status: 'completed', doneWhen },
    ]);
    await screen.findByText('Every invoice is exported');
    expect(row('Every invoice is exported')).toContain('the task is completed');
    expect(screen.queryByText('Not this one')).toBeNull();
  });

  it('shows the task that still runs when its workspace had others', async () => {
    show([], undefined, [], autoTeam(SETTINGS), [
      { workspaceId: 'ws', status: 'interrupted', doneWhen: ['Stopped'] },
      { workspaceId: 'ws', status: 'dispatched', doneWhen: ['Open'] },
      { workspaceId: 'ws', status: 'completed', doneWhen: ['Old'] },
    ]);
    expect(await screen.findByText('Open')).toBeTruthy();
    expect(screen.queryByText('Old')).toBeNull();
    expect(screen.queryByText('Stopped')).toBeNull();
  });

  it('says so when the team does not run the checks', async () => {
    const team = autoTeam(SETTINGS);
    team.steps.checks = false;
    show([], undefined, [], team);
    expect(
      await screen.findByText('The team of this mission does not run checks.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Run now' })).toBeNull();
  });
});
