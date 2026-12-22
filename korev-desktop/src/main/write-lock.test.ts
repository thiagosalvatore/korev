import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { writeLock } from './write-lock';

it('stops every write in a locked folder, except in the open one', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'korev "lock" '));
  const notes = path.join(dir, '.context');
  await mkdir(notes);
  const [command, ...args] = await writeLock([dir], [notes]);

  const script = 'echo x > code.ts; echo x > .context/notes.md; true';
  await promisify(execFile)(command, [...args, 'sh', '-c', script], {
    cwd: dir,
  });

  expect(await readdir(dir)).toEqual(['.context']);
  expect(await readdir(notes)).toEqual(['notes.md']);
  await rm(dir, { recursive: true, force: true });
});
