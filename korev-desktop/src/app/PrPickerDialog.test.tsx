import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppState } from '../shared/model';
import { PrPickerDialog } from './PrPickerDialog';
import { getUi, resetUiForTests, setUi } from './ui-store';

const pullRequest = {
  number: 42,
  title: 'Add install steps',
  headRefName: 'octo/install',
  baseRefName: 'main',
  author: 'octo',
  isDraft: false,
};

const state = {
  repos: [{ id: 'r1', name: 'web' }],
  workspaces: [],
} as unknown as AppState;

afterEach(() => {
  cleanup();
  resetUiForTests();
  localStorage.clear();
});

const call = vi.fn(async (method: string) => {
  if (method === 'listPullRequests') return [pullRequest];
  if (method === 'reviewPullRequest')
    return { ok: true, value: { askChatId: 'review-1' } };
  return null;
});

beforeEach(() => {
  call.mockClear();
  window.korev = { call, on: () => () => {} } as unknown as Window['korev'];
});

function openReviewPicker() {
  act(() => setUi({ prPicker: 'review' }));
  render(<PrPickerDialog state={state} />);
}

async function pickPullRequest() {
  const [option] = await screen.findAllByRole('option', {
    name: /#42 Add install steps/,
  });
  fireEvent.click(option);
  await waitFor(() => expect(getUi().prPicker).toBeNull());
}

describe('PrPickerDialog', () => {
  it('starts a review of the picked pull request and opens its chat', async () => {
    openReviewPicker();

    expect(
      screen.getByRole('dialog', { name: 'Review a pull request' }),
    ).toBeTruthy();
    await pickPullRequest();

    expect(call).toHaveBeenCalledWith('reviewPullRequest', ['r1', 42]);
    expect(getUi().page).toMatchObject({ kind: 'ask', askChatId: 'review-1' });
  });
});
