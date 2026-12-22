import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppState, Workspace } from '../../shared/model';
import { FolderMenu } from './FolderMenu';

const call = vi.fn(async (method: string, _args: unknown[]) =>
  method === 'createWorkspaceFolder' ? { id: 'design', name: 'Design' } : null,
);

const lane = { groupId: 'g', folderId: 'lanes' } as Workspace;
const state = {
  workspaces: [lane],
  workspaceFolders: [
    { id: 'web-launch', repoId: 'web', name: 'Launch' },
    { id: 'api-launch', repoId: 'api', name: 'Launch' },
    { id: 'billing', repoId: null, name: 'Billing', forLanes: false },
    { id: 'lanes', repoId: 'web', name: 'login', forLanes: true },
  ],
} as unknown as AppState;

beforeEach(() => {
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

afterEach(() => {
  cleanup();
  call.mockClear();
});

function openMenu(folderId: string | null) {
  render(<FolderMenu state={state} mission={{ id: 'login', folderId }} />);
  fireEvent.click(screen.getByRole('button', { name: /folder/i }));
}

const choices = () =>
  screen.getAllByRole('menuitem').map((item) => item.textContent);

it('offers every folder that a person made, once for each name', () => {
  openMenu(null);
  expect(choices()).toEqual(['No folder', 'Billing', 'Launch', 'New folder…']);

  fireEvent.click(screen.getByRole('menuitem', { name: 'Billing' }));

  expect(call).toHaveBeenCalledWith('moveMission', ['login', 'billing']);
});

it('takes a mission out of its folder', () => {
  openMenu('api-launch');
  fireEvent.click(screen.getByRole('menuitem', { name: 'No folder' }));
  expect(call).toHaveBeenCalledWith('moveMission', ['login', null]);
});

it('moves a mission into a new folder that belongs to no repository', async () => {
  openMenu(null);
  fireEvent.click(screen.getByRole('menuitem', { name: 'New folder…' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), {
    target: { value: 'Design' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create' }));

  await waitFor(() =>
    expect(call).toHaveBeenCalledWith('moveMission', ['login', 'design']),
  );
  expect(call).toHaveBeenCalledWith('createWorkspaceFolder', [null, 'Design']);
});

it('deletes every folder that shows under the same name', () => {
  openMenu('api-launch');
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete this folder' }));
  expect(call.mock.calls).toEqual([
    ['deleteWorkspaceFolder', ['web-launch']],
    ['deleteWorkspaceFolder', ['api-launch']],
  ]);
});
