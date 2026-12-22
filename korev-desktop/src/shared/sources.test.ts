import { expect, it } from 'vitest';
import type { ChatItem } from './model';
import { answerSources, excerpts } from './sources';

const asked = { id: 'u', kind: 'user', text: 'Why?' } as ChatItem;
const done = { id: 'r', kind: 'result', ok: true } as ChatItem;
const said = (text: string) =>
  ({ id: text, kind: 'assistant', text }) as ChatItem;

it('collects the lines that the latest answer names, once for each file', () => {
  expect(
    answerSources([
      asked,
      said('See `src/old.ts:1`.'),
      done,
      asked,
      said('The key is in `src/limit.ts:18` and [here](src/limit.ts:30-32).'),
      asked,
      said('/work/acme-api/src/limits.ts:2-4 has the number. `npm test` runs.'),
      said(
        '`src/(tabs)/[id].svelte:42:7`, `Dockerfile:5` and [there](a.ts#L3-L4)',
      ),
      said('It is 10:30, and `src/other.ts` has no line.'),
    ]),
  ).toEqual([
    {
      file: 'src/limit.ts',
      lines: [
        { from: 18, to: 18 },
        { from: 30, to: 32 },
      ],
    },
    { file: '/work/acme-api/src/limits.ts', lines: [{ from: 2, to: 4 }] },
    { file: 'src/(tabs)/[id].svelte', lines: [{ from: 42, to: 42 }] },
    { file: 'Dockerfile', lines: [{ from: 5, to: 5 }] },
    { file: 'a.ts', lines: [{ from: 3, to: 4 }] },
  ]);
});

it('keeps the files of the last answer that names any', () => {
  const answer = said('See `src/limit.ts:18`.');
  expect(
    answerSources([asked, answer, done, asked, said('Yes.')]),
  ).toHaveLength(1);
  expect(answerSources([asked, said('Yes.')])).toEqual([]);
});

it('shows the lines around the named ones, and joins parts that touch', () => {
  const text = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`);
  const parts = excerpts(text.join('\n'), [
    { from: 30, to: 30 },
    { from: 2, to: 2 },
    { from: 6, to: 7 },
    { from: 99, to: 99 },
  ]);
  expect(
    parts.map((lines) => [
      lines[0].number,
      lines.at(-1)!.number,
      lines.filter(({ named }) => named).map(({ number }) => number),
    ]),
  ).toEqual([
    [1, 10, [2, 6, 7]],
    [27, 33, [30]],
  ]);
});
