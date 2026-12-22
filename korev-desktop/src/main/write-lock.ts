import { lstat, realpath } from 'node:fs/promises';

const SANDBOX = '/usr/bin/sandbox-exec';

// The prompt alone does not stop an agent, and its own settings do not cover every tool.
const isLink = (dir: string) =>
  lstat(dir).then(
    (stats) => stats.isSymbolicLink(),
    () => false,
  );

export async function writeLock(
  locked: string[],
  open: string,
): Promise<string[]> {
  const paths = await Promise.all(
    [open, ...locked].map((dir) => realpath(dir).catch(() => dir)),
  );
  const param = (index: number) => `(param "DIR${index}")`;
  // Without these, a link or a new .context folder would open the rest of the workspace.
  const openRules = [
    `(allow file-write* (subpath ${param(0)}))`,
    `(deny file-write-unlink (literal ${param(0)}))`,
  ];
  const rules = [
    '(version 1)',
    '(allow default)',
    '(deny file-link)',
    ...locked.map(
      (_, index) => `(deny file-write* (subpath ${param(index + 1)}))`,
    ),
    ...((await isLink(open)) ? [] : openRules),
  ];
  return [
    SANDBOX,
    ...paths.flatMap((dir, index) => ['-D', `DIR${index}=${dir}`]),
    '-p',
    rules.join('\n'),
  ];
}
