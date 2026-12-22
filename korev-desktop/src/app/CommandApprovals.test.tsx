import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AppState } from '../shared/model';
import { CommandApprovalDialog, CommandsWaiting } from './CommandApprovals';
import { resetUiForTests } from './ui-store';

afterEach(() => {
  cleanup();
  resetUiForTests();
});

const state = {
  repos: [{ id: 'r1', name: 'acme-web' }],
  commandApprovals: [
    {
      id: 'r1:0:a:b',
      repoId: 'r1',
      workspaceIds: [],
      commands: [
        { id: 'a', name: 'Setup', value: 'npm ci', changed: true },
        { id: 'b', name: 'Variable PATH', value: 'PATH=./bin', changed: false },
      ],
    },
  ],
} as unknown as AppState;

it('shows every command, can wait, and allows only what it showed', async () => {
  const call = vi.fn(async () => undefined);
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
  render(
    <>
      <CommandApprovalDialog state={state} />
      <CommandsWaiting state={state} />
    </>,
  );
  expect(screen.getByText('npm ci')).toBeTruthy();
  expect(screen.getByText('PATH=./bin')).toBeTruthy();
  const later = screen.getByRole('button', { name: 'Decide later' });
  expect(document.activeElement).toBe(later);

  fireEvent.click(later);
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(call).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Review' }));
  const allow = screen.getByRole('button', { name: 'Allow and run' });
  fireEvent.click(allow);
  expect(call).not.toHaveBeenCalled();
  await waitFor(() => expect(allow).toHaveProperty('disabled', false));
  fireEvent.click(allow);
  expect(call).toHaveBeenCalledWith('answerCommands', ['r1', ['a', 'b'], true]);
});
