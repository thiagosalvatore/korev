import { realpath } from 'node:fs/promises';

const SANDBOX = '/usr/bin/sandbox-exec';

// The prompt alone does not stop an agent, and its own settings do not cover every tool.
export async function writeLock(
  locked: string[],
  open: string[],
): Promise<string[]> {
  const real = (dirs: string[]) =>
    Promise.all(dirs.map((dir) => realpath(dir).catch(() => dir)));
  const [lockedDirs, openDirs] = await Promise.all([real(locked), real(open)]);
  const paths = [...lockedDirs, ...openDirs];
  const rules = paths.map((_, index) => {
    const verb = index < lockedDirs.length ? 'deny' : 'allow';
    return `(${verb} file-write* (subpath (param "DIR${index}")))`;
  });
  return [
    SANDBOX,
    ...paths.flatMap((dir, index) => ['-D', `DIR${index}=${dir}`]),
    '-p',
    ['(version 1)', '(allow default)', ...rules].join('\n'),
  ];
}
