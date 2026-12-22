import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  FoundChecks,
  Repo,
  RepoCheck,
  TriedCheck,
} from '../../../shared/model';
import type { RepoSettingsView } from '../../../shared/repo-settings';
import { RepoChecks } from './RepoChecks';

const REPO = { id: 'web', name: 'acme-web', path: '/code/web' } as Repo;
const TESTS: RepoCheck = { name: 'tests', run: 'npm test', when: 'each-task' };
const LINT: RepoCheck = {
  name: 'lint',
  run: 'npm run lint',
  when: 'each-task',
};
const E2E: RepoCheck = { name: 'e2e', run: 'npm run e2e', when: 'before-pr' };
const FORMAT: RepoCheck = {
  name: 'format',
  run: 'npm run format:check',
  when: 'each-task',
};
const FOUND: FoundChecks = {
  read: ['package.json', '.github/workflows/ci.yml'],
  checks: [
    { ...TESTS, file: 'package.json', inCi: true },
    { ...E2E, file: 'package.json', inCi: true },
    { ...FORMAT, file: 'package.json', inCi: false },
  ],
  leftOut: ['npm run deploy'],
};

function serve(
  checks: RepoCheck[],
  layer = 'app',
  commentsInSettingsFile = false,
) {
  const view = {
    checks,
    sources: { checks: layer },
    commentsInSettingsFile,
  } as RepoSettingsView;
  vi.mocked(window.korev.call).mockImplementation(async (method) => {
    if (method === 'repoConfig') return { ...view };
    if (method === 'findChecks') return FOUND;
    return { ok: true, value: undefined };
  });
}

function saved() {
  return vi
    .mocked(window.korev.call)
    .mock.calls.filter(([method]) => method === 'saveRepoSettings')
    .map(([, args]) => args);
}

async function type(label: string, text: string, index = -1) {
  const field = (await screen.findAllByLabelText(label)).at(index)!;
  fireEvent.change(field, { target: { value: text } });
  fireEvent.blur(field);
}

beforeEach(() => {
  window.korev = {
    call: vi.fn(),
    on: () => () => {},
  } as unknown as Window['korev'];
});
afterEach(cleanup);

describe('the checks of a repository', () => {
  it('adds only the found checks that you pick', async () => {
    serve([TESTS]);
    render(<RepoChecks repo={REPO} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Find checks' }));
    const dialog = within(await screen.findByRole('dialog'));

    expect(await dialog.findByText(/It ran nothing/)).toBeTruthy();
    expect(dialog.getByText('npm run deploy')).toBeTruthy();
    const box = (name: string) =>
      dialog.getByRole('checkbox', { name }) as HTMLInputElement;
    expect(box('Add tests').disabled).toBe(true);
    expect(box('Add e2e').checked).toBe(true);
    expect(box('Add format').checked).toBe(false);
    expect(saved()).toEqual([]);

    fireEvent.click(box('Add format'));
    fireEvent.click(box('Add e2e'));
    fireEvent.click(dialog.getByRole('button', { name: 'Add 1 check' }));

    expect(saved()).toEqual([['web', { checks: [TESTS, FORMAT] }, 'app']]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tries a command, shows its output, and forgets it when the command changes', async () => {
    const tried: TriedCheck = {
      state: 'failed',
      output: '1 failed, 38 passed',
    };
    window.korev.call = vi.fn(async (method: string) => {
      if (method === 'tryCheck') return tried;
      return { checks: [TESTS], sources: { checks: 'app' } };
    });
    render(<RepoChecks repo={REPO} />);
    const name = 'Try tests on the main branch';
    fireEvent.click(await screen.findByRole('button', { name }));
    expect(await screen.findByText(/fails on the main branch/)).toBeTruthy();
    expect(screen.getByText('1 failed, 38 passed')).toBeTruthy();
    expect(window.korev.call).toHaveBeenCalledWith('tryCheck', ['web', TESTS]);

    await type('Command', 'npm run unit');
    expect(screen.queryByText('1 failed, 38 passed')).toBeNull();
  });

  function serveSlowTry(checks: RepoCheck[]) {
    serve(checks);
    const answer = vi.mocked(window.korev.call).getMockImplementation()!;
    const finish = Promise.withResolvers<TriedCheck | null>();
    const save = Promise.withResolvers<void>();
    const calls: string[] = [];
    vi.mocked(window.korev.call).mockImplementation(async (method, args) => {
      calls.push(method);
      if (method === 'tryCheck') return finish.promise;
      if (method === 'saveRepoSettings') await save.promise;
      return answer(method, args);
    });
    return { finish: finish.resolve, save: save.resolve, calls };
  }

  const button = (name: string) =>
    screen.findByRole('button', { name }) as Promise<HTMLButtonElement>;

  it('tries one check at a time, and keeps the result with its check', async () => {
    const { finish, save } = serveSlowTry([TESTS, LINT, E2E]);
    save();
    render(<RepoChecks repo={REPO} />);
    fireEvent.click(await button('Try lint on the main branch'));
    expect((await button('Try e2e on the main branch')).disabled).toBe(true);

    fireEvent.click(await button('Remove tests'));
    finish({ state: 'failed', output: 'lint is wrong' });
    const output = await screen.findByText('lint is wrong');
    const row = output.closest('li')!;
    expect(within(row).getByDisplayValue('npm run lint')).toBeTruthy();
  });

  it('stops a try when you leave the page', async () => {
    const { calls } = serveSlowTry([TESTS]);
    const { unmount } = render(<RepoChecks repo={REPO} />);
    fireEvent.click(await button('Try tests on the main branch'));
    await screen.findByRole('button', { name: 'Stop tests' });
    expect(calls).not.toContain('stopTry');
    unmount();
    expect(calls).toContain('stopTry');
  });

  it('saves a changed command before it tries it', async () => {
    const { calls, save } = serveSlowTry([TESTS]);
    render(<RepoChecks repo={REPO} />);
    await type('Command', 'npm run unit');
    fireEvent.click(await button('Try tests on the main branch'));
    await screen.findByRole('button', { name: 'Stop tests' });
    expect(calls).not.toContain('tryCheck');
    save();
    await vi.waitFor(() => expect(calls).toContain('tryCheck'));
  });

  it('does not start a try that you stop while its command is saved', async () => {
    const { calls, save } = serveSlowTry([TESTS]);
    render(<RepoChecks repo={REPO} />);
    await type('Command', 'npm run unit');
    fireEvent.click(await button('Try tests on the main branch'));
    fireEvent.click(await button('Stop tests'));
    save();
    await button('Try tests on the main branch');
    expect(calls).not.toContain('tryCheck');
  });

  it('saves a check that you add by hand, and none that you cancel', async () => {
    serve([]);
    render(<RepoChecks repo={REPO} />);
    const open = async () =>
      fireEvent.click(
        await screen.findByRole('button', { name: 'Add one by hand' }),
      );
    await open();
    await type('Command', 'npm run lint');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(saved()).toEqual([]);

    await open();
    await type('Name', 'lint');
    await type('Command', 'npm run lint');
    fireEvent.click(screen.getByRole('button', { name: 'Add check' }));
    expect(saved()).toEqual([['web', { checks: [LINT] }, 'app']]);
  });

  it('shows the saved checks again after a failure', async () => {
    serve([TESTS]);
    const answer = vi.mocked(window.korev.call).getMockImplementation()!;
    vi.mocked(window.korev.call).mockImplementation(async (method, args) => {
      if (method === 'saveRepoSettings') throw new Error('EACCES');
      if (method === 'findChecks') throw new Error('ENOENT');
      return answer(method, args);
    });
    render(<RepoChecks repo={REPO} />);
    const name = 'Remove tests';
    fireEvent.click(await screen.findByRole('button', { name }));
    expect(screen.queryByRole('button', { name })).toBeNull();
    expect(await screen.findByRole('button', { name })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Find checks' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ENOENT');
  });

  it('removes a check that you remove as soon as it shows', async () => {
    serve([TESTS]);
    const button = () => screen.queryByRole('button', { name: 'Remove tests' });
    const leftAfterClick = new Promise((resolve) => {
      const watcher = new MutationObserver(() => {
        const remove = button();
        if (!remove) return;
        watcher.disconnect();
        fireEvent.click(remove);
        resolve(button());
      });
      watcher.observe(document.body, { childList: true, subtree: true });
    });
    render(<RepoChecks repo={REPO} />);
    expect(await leftAfterClick).toBeNull();
  });

  it('changes and removes checks in the file they come from', async () => {
    serve([TESTS, LINT], 'settings.toml');
    render(<RepoChecks repo={REPO} />);
    await type('Command', '', 0);
    expect(saved()).toEqual([]);
    fireEvent.change(screen.getAllByLabelText('When')[0], {
      target: { value: 'before-pr' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Remove lint' }));
    const slowTests = { ...TESTS, when: 'before-pr' };
    expect(saved()).toEqual([
      ['web', { checks: [slowTests, LINT] }, 'file'],
      ['web', { checks: [slowTests] }, 'file'],
    ]);
  });

  it('never rewrites a settings file that has comments', async () => {
    serve([TESTS], 'settings.toml', true);
    render(<RepoChecks repo={REPO} />);
    expect(await screen.findByText(/Korev would remove them/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Find checks' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove tests' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open the file' }));
    expect(window.korev.call).toHaveBeenCalledWith('openRepoSettingsFile', [
      'web',
      'settings.toml',
    ]);
  });
});
