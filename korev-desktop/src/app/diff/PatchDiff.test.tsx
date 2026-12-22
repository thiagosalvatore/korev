import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { PatchDiff } from './FileDiff';

afterEach(cleanup);

it('comments on a line of a patch that has no workspace', () => {
  const onComment = vi.fn();
  render(
    <PatchDiff
      change={{ path: 'limits.ts', status: 'M', additions: 1, deletions: 0 }}
      patch={'@@ -1 +1,2 @@\n a\n+const LIMIT = 100;'}
      layout="unified"
      comments={[]}
      reviewThreads={[]}
      viewed={false}
      onViewedChange={() => {}}
      onComment={onComment}
      onDeleteComment={() => {}}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: '2' }));
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Read this from the settings' },
  });
  fireEvent.keyDown(screen.getByRole('textbox'), {
    key: 'Enter',
    metaKey: true,
  });
  expect(onComment).toHaveBeenCalledWith(
    expect.objectContaining({
      file: 'limits.ts',
      line: 2,
      code: 'const LIMIT = 100;',
      body: 'Read this from the settings',
    }),
  );
});
