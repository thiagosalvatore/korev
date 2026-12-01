import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ModelChoice } from '../../shared/model';
import { ComposerToolbar, type ComposerToolbarProps } from './ComposerToolbar';

afterEach(cleanup);

const MODELS: ModelChoice[] = [
  { agent: 'claude', id: 'claude-opus-5-5', label: 'Opus 5.5' },
  { agent: 'codex', id: 'gpt-6-sol', label: 'GPT-6-Sol' },
  {
    agent: 'antigravity',
    id: 'gemini-4-hydrogen-high',
    label: 'Gemini 4 Hydrogen (High)',
  },
  {
    agent: 'antigravity',
    id: 'gemini-4-hydrogen-low',
    label: 'Gemini 4 Hydrogen (Low)',
  },
];

function renderToolbar(change: Partial<ComposerToolbarProps> = {}) {
  const props: ComposerToolbarProps = {
    agent: 'claude',
    models: MODELS,
    loadout: [],
    model: 'claude-opus-5-5',
    effort: 'high',
    fast: false,
    planMode: false,
    hasSnippets: false,
    running: false,
    canSend: true,
    onAttach: vi.fn(),
    onInsertSnippet: vi.fn(),
    onModelChange: vi.fn(),
    onEffortChange: vi.fn(),
    onFastChange: vi.fn(),
    onPlanModeChange: vi.fn(),
    onSend: vi.fn(),
    ...change,
  };
  render(<ComposerToolbar {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Model' }));
  return props;
}

function search(text: string) {
  fireEvent.change(screen.getByRole('searchbox', { name: 'Search models' }), {
    target: { value: text },
  });
}

function shownModels() {
  return screen.getAllByRole('menuitem').map((item) => item.textContent);
}

describe('model picker search', () => {
  it('opens with the search box focused', () => {
    renderToolbar();

    expect(screen.getByRole('searchbox', { name: 'Search models' })).toBe(
      document.activeElement,
    );
  });

  it('keeps the models that match every word', () => {
    renderToolbar();

    search('hydrogen low');

    expect(shownModels()).toEqual(['Gemini 4 Hydrogen (Low)']);
  });

  it('finds every model of an agent by its name', () => {
    renderToolbar();

    search('antigravity');

    expect(shownModels()).toEqual([
      'Gemini 4 Hydrogen (High)',
      'Gemini 4 Hydrogen (Low)',
    ]);
  });

  it('picks the first match on Enter', () => {
    const props = renderToolbar();

    search('gpt');
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' });

    expect(props.onModelChange).toHaveBeenCalledWith(MODELS[1]);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('says so when nothing matches', () => {
    renderToolbar();

    search('llama');

    expect(screen.queryAllByRole('menuitem')).toEqual([]);
    expect(screen.getByText('No matching models')).toBeTruthy();
  });
});

describe('effort picker', () => {
  it('shows the effort a model falls back to when none is saved', () => {
    renderToolbar({
      agent: 'antigravity',
      models: [
        {
          agent: 'antigravity',
          id: 'gemini-4-hydrogen',
          label: 'Gemini 4 Hydrogen',
          efforts: ['low', 'high'],
        },
      ],
      model: 'gemini-4-hydrogen',
      effort: '',
    });

    expect(screen.getByRole('button', { name: 'Effort' }).textContent).toBe(
      'high',
    );
  });
});
