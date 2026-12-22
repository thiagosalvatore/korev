import { execFile } from 'node:child_process';
import {
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { writeLock } from './write-lock';

it('stops every write in a locked folder, except in the open one', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'korev "lock" '));
  const notes = path.join(dir, '.context');
  await mkdir(notes);
  await writeFile(path.join(dir, 'README.md'), 'read me');
  const [command, ...args] = await writeLock([dir], notes);

  const script = [
    'echo x > code.ts',
    'ln README.md .context/README.md && echo x > .context/README.md',
    'rm -r .context && ln -s . .context',
    'echo x > .context/notes.md',
  ].join('\n');
  await promisify(execFile)(command, [...args, 'sh', '-c', script], {
    cwd: dir,
  });

  expect(await readdir(dir)).toEqual(['.context', 'README.md']);
  expect((await lstat(notes)).isDirectory()).toBe(true);
  expect(await readdir(notes)).toEqual(['notes.md']);
  expect(await readFile(path.join(dir, 'README.md'), 'utf8')).toBe('read me');
  await rm(dir, { recursive: true, force: true });
});

it('opens nothing when .context is a link', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'korev-lock-'));
  const notes = path.join(dir, '.context');
  await symlink('.', notes);
  const [command, ...args] = await writeLock([dir], notes);

  await promisify(execFile)(
    command,
    [...args, 'sh', '-c', 'echo x > .context/code.ts; true'],
    { cwd: dir },
  );

  expect(await readdir(dir)).toEqual(['.context']);
  await rm(dir, { recursive: true, force: true });
});
