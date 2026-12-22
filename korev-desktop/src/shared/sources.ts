import type { ChatItem } from './model';

export interface LineRange {
  from: number;
  to: number;
}

export interface AnswerSource {
  file: string;
  lines: LineRange[];
}

export interface SourceLine {
  number: number;
  text: string;
  named: boolean;
}

const LINES_AROUND = 3;
const MAX_NAMED_LINES = 40;
const NAMED_LINES = new RegExp(
  [
    '(?:`|\\]\\(|(?:^|[\\s(;])(?=/))',
    '(?<file>[^`\\s]+?)',
    '(?::|#L)(?<from>\\d+)(?::\\d+)?(?:-L?(?<to>\\d+))?(?!\\w)',
  ].join(''),
  'gm',
);

function namedLines(text: string) {
  return [...text.matchAll(NAMED_LINES)].map(({ groups }) => {
    const { file, from, to } = groups!;
    const first = Number(from);
    const last = Math.min(Number(to ?? from), first + MAX_NAMED_LINES - 1);
    return { file, lines: { from: first, to: Math.max(first, last) } };
  });
}

function sourcesOf(answer: string[]): AnswerSource[] {
  const byFile = new Map<string, LineRange[]>();
  for (const { file, lines } of answer.flatMap(namedLines))
    byFile.set(file, [...(byFile.get(file) ?? []), lines]);
  return [...byFile].map(([file, lines]) => ({ file, lines }));
}

export function answerSources(items: ChatItem[]): AnswerSource[] {
  const answers: string[][] = [[]];
  for (const item of items) {
    if (item.kind === 'result') answers.push([]);
    if (item.kind === 'assistant') answers.at(-1)!.push(item.text);
  }
  return (
    answers
      .toReversed()
      .map(sourcesOf)
      .find((sources) => sources.length) ?? []
  );
}

export function excerpts(text: string, ranges: LineRange[]): SourceLine[][] {
  const parts: SourceLine[][] = [];
  text.split('\n').forEach((line, index) => {
    const number = index + 1;
    const near = (distance: number) =>
      ranges.some(
        ({ from, to }) => number >= from - distance && number <= to + distance,
      );
    if (!near(LINES_AROUND)) return;
    const shown = { number, text: line, named: near(0) };
    if (parts.at(-1)?.at(-1)?.number === index) parts.at(-1)!.push(shown);
    else parts.push([shown]);
  });
  return parts;
}
