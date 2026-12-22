import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionCard, PlanReview } from './PermissionCard';

afterEach(cleanup);

beforeEach(() => {
  window.korev = {
    call: vi.fn(async () => null),
    on: () => () => {},
  } as unknown as Window['korev'];
});

describe('PlanReview lanes across repositories', () => {
  const plan = [
    '## Lanes',
    '### korev-desktop',
    'UI.',
    '### API',
    'Endpoint.',
  ].join('\n');
  const repos = [
    { id: 'desktop', name: 'korev-desktop' },
    { id: 'api', name: 'korev-api' },
    { id: 'docs', name: 'docs' },
  ];

  function renderLanes() {
    const onApprove = vi.fn();
    render(
      <PlanReview
        plan={plan}
        showPlan={false}
        laneRepos={repos}
        onApprove={onApprove}
      />,
    );
    return onApprove;
  }

  it('splits off a single lane that belongs to another repository', () => {
    const onApprove = vi.fn();
    render(
      <PlanReview
        plan={['## Lanes', '### API', 'Endpoint.'].join('\n')}
        showPlan={false}
        laneRepos={repos}
        onApprove={onApprove}
      />,
    );

    expect(screen.queryByText(/This workspace/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /split off 1 lane/ }));

    expect(onApprove).toHaveBeenCalledWith([
      { name: 'API', body: 'Endpoint.', repoId: 'api' },
    ]);
  });

  it('splits the lane of its own repository off too, so this chat coordinates', () => {
    const onApprove = renderLanes();

    expect(screen.getByText(/It coordinates them/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /split off 2 lanes/ }));

    expect(onApprove).toHaveBeenCalledWith([
      { name: 'korev-desktop', body: 'UI.', repoId: 'desktop' },
      { name: 'API', body: 'Endpoint.', repoId: 'api' },
    ]);
  });

  it('splits the lanes off as unattended workspaces', () => {
    const onApprove = renderLanes();

    fireEvent.click(
      screen.getByRole('button', { name: 'Split off unattended' }),
    );

    expect(onApprove).toHaveBeenCalledWith(expect.any(Array), true);
  });

  it('keeps a lone lane of its own repository here', () => {
    const onApprove = vi.fn();
    render(
      <PlanReview
        plan={['## Lanes', '### korev-desktop', 'UI.'].join('\n')}
        showPlan={false}
        laneRepos={repos}
        onApprove={onApprove}
      />,
    );

    expect(screen.queryByRole('button', { name: /split off/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Approve here' }));

    expect(onApprove).toHaveBeenCalledWith([]);
  });

  it('splits a lane off to the repository the user picks', () => {
    const onApprove = renderLanes();

    fireEvent.change(
      screen.getByRole('combobox', { name: 'Repository for API' }),
      { target: { value: 'docs' } },
    );
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Split off korev-desktop' }),
    );
    fireEvent.click(screen.getByRole('button', { name: /split off 1 lane/ }));

    expect(onApprove).toHaveBeenCalledWith([
      { name: 'API', body: 'Endpoint.', repoId: 'docs' },
    ]);
  });
});

describe('PlanReview lanes in one repository', () => {
  it('splits off every lane by default and keeps unticked ones here', () => {
    const onApprove = vi.fn();
    render(
      <PlanReview
        plan={['## Lanes', '### api', 'Endpoint.', '### ui', 'Page.'].join(
          '\n',
        )}
        showPlan={false}
        onApprove={onApprove}
      />,
    );

    expect(screen.getByText(/It coordinates them/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Split off ui' }));
    expect(screen.queryByText(/It coordinates them/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /split off 1 lane/ }));

    expect(onApprove).toHaveBeenCalledWith([
      { name: 'api', body: 'Endpoint.', repoId: undefined },
    ]);
  });
});

describe('PlanReview copy', () => {
  it('copies the plan as markdown', async () => {
    const write = vi.fn(async () => {});
    vi.stubGlobal('navigator', { clipboard: { write } });
    vi.stubGlobal(
      'ClipboardItem',
      class {
        constructor(readonly items: Record<string, Blob>) {}
      },
    );
    const plan = '# Ship it\n\n- Step one.';
    render(<PlanReview plan={plan} showPlan onApprove={vi.fn()} />);

    fireEvent.click(screen.getByRole('button', { name: 'Copy plan' }));

    await vi.waitFor(() => expect(write).toHaveBeenCalled());
    const [[[{ items }]]] = write.mock.calls as unknown as [
      [[{ items: Record<string, Blob> }]],
    ];
    expect(await items['text/plain'].text()).toBe(plan);
    vi.unstubAllGlobals();
  });
});

describe('PermissionCard after a plan is resolved', () => {
  it('opens the approved plan', () => {
    render(
      <PermissionCard
        item={{
          id: 'plan-1',
          kind: 'permission',
          tool: 'ExitPlanMode',
          summary: 'Ship it',
          detail: '',
          questions: null,
          plan: '# Ship it\n\nStep one.',
          status: 'allowed',
        }}
        onRespond={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));

    expect(screen.getByRole('dialog').textContent).toContain('Step one.');
  });
});

it('takes the focus for a command only when the chat may take it', () => {
  const item = {
    id: 'p',
    kind: 'permission',
    tool: 'Bash',
    summary: 'npm test',
    detail: '',
    plan: null,
    questions: null,
    status: 'pending',
  } as const;
  const hasFocus = () =>
    document.activeElement === screen.getByRole('button', { name: 'Allow' });
  const { unmount } = render(
    <PermissionCard item={item} onRespond={vi.fn()} />,
  );
  expect(hasFocus()).toBe(true);
  unmount();
  render(<PermissionCard item={item} autoFocus={false} onRespond={vi.fn()} />);
  expect(hasFocus()).toBe(false);
});
