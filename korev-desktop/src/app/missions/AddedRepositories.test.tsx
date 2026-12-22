import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState, RepoCheck } from '../../shared/model';
import { openAddedRepo } from '../actions';
import { openProject } from '../Sidebar';
import { Toaster } from '../ui/toast';
import { getUi, resetUiForTests, setUi } from '../ui-store';
import { AddedRepositories } from './AddedRepositories';

const repo = { id: 'web', name: 'acme-web' };
const other = { id: 'api', name: 'acme-api' };
const state = { repos: [repo, other] } as unknown as AppState;
const TESTS: RepoCheck = { name: 'Tests', run: 'npm test', when: 'each-task' };

let checks: RepoCheck[];
const call = vi.fn(async (method: string, _args: unknown[]) => {
  switch (method) {
    case 'addRepo':
      return { ok: true, value: repo };
    case 'repoConfig':
      return { checks, sources: { checks: 'app' } };
    case 'findChecks':
      return {
        read: ['package.json'],
        checks: [{ ...TESTS, file: 'package.json', inCi: true }],
        leftOut: [],
      };
    default:
      return { ok: true, value: undefined };
  }
});

beforeEach(() => {
  checks = [];
  setUi({ newUi: true });
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  resetUiForTests();
  call.mockClear();
});

it('offers to find the checks of a repository that you add, and saves the picked ones', async () => {
  await openProject();
  expect(getUi().missionPage).toMatchObject({ kind: 'home', repoIds: ['web'] });
  render(<AddedRepositories state={state} />);

  fireEvent.click(await screen.findByRole('button', { name: 'Find checks' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Add 1 check' }));

  await waitFor(() =>
    expect(screen.queryByText('acme-web is added')).toBeNull(),
  );
  expect(call).toHaveBeenCalledWith('saveRepoSettings', [
    'web',
    { checks: [TESTS] },
    'app',
  ]);
});

it('keeps your picks when Korev cannot save them', async () => {
  await openProject();
  render(
    <Toaster>
      <AddedRepositories state={state} />
    </Toaster>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Find checks' }));
  const add = await screen.findByRole('button', { name: 'Add 1 check' });
  call.mockRejectedValueOnce(new Error('The disk is full'));
  fireEvent.click(add);
  expect(await screen.findByText('The disk is full')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Add 1 check' })).toBeTruthy();
});

it('asks for each repository that you add, until you say not now', async () => {
  await openProject();
  openAddedRepo('api');
  render(<AddedRepositories state={state} />);
  await screen.findByText('acme-api is added');
  fireEvent.click(screen.getAllByRole('button', { name: 'Not now' })[0]);
  expect(screen.queryByText('acme-web is added')).toBeNull();
  expect(screen.getByText('acme-api is added')).toBeTruthy();
});

it('asks nothing for a repository that already has checks', async () => {
  checks = [TESTS];
  await openProject();
  render(<AddedRepositories state={state} />);
  await waitFor(() => expect(getUi().addedRepoIds).toEqual([]));
  expect(screen.queryByText('acme-web is added')).toBeNull();
});
