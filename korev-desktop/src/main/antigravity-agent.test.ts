import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PLAN_TOOL, type ChatItem } from '../shared/model';
import { parseJsonLine } from './agent-events';
import {
  antigravityArgs,
  antigravityUserMessage,
  createAntigravityParser,
  parseAntigravityModels,
} from './antigravity-agent';
import type { TurnRequest } from './agents';

const FIXTURE = path.resolve(
  __dirname,
  '../../test-support/antigravity-turn.jsonl',
);

const NEW_CHAT: TurnRequest = {
  model: 'gemini-3-pro',
  planMode: false,
  readOnly: false,
  writeLocked: false,
  noShell: false,
  noQuestions: false,
  effort: '',
  fast: false,
  toolApprovals: false,
  codexAutoReview: true,
  korevCli: false,
  resumeId: null,
  fork: false,
  newSessionId: 'chat-2',
  systemPrompt: '',
  addDirs: [],
};

function latestById(items: ChatItem[]): ChatItem[] {
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

describe('antigravity args', () => {
  it.each<[string, Partial<TurnRequest>, string, string | null]>([
    [
      'writes without asking',
      {},
      '--input-format stream-json --output-format stream-json --model gemini-3-pro --dangerously-skip-permissions',
      '--mode plan',
    ],
    ['plans', { planMode: true }, '--mode plan', 'dangerously'],
    ['stays read-only', { readOnly: true }, '--mode plan', 'dangerously'],
    ['resumes', { resumeId: 'conv-1' }, '--conversation conv-1', null],
    [
      'starts over instead of sharing a forked conversation',
      { resumeId: 'conv-1', fork: true },
      '--model',
      '--conversation',
    ],
    ['uses its own default model', { model: '' }, '--output-format', '--model'],
    [
      'picks the slug for the chosen effort',
      { model: 'gemini-4-hydrogen', effort: 'xhigh' },
      '--model gemini-4-hydrogen-xhigh',
      null,
    ],
    [
      'reaches the extra dirs',
      { addDirs: ['/repo/.git', '/attachments'] },
      '--add-dir /repo/.git --add-dir /attachments',
      null,
    ],
  ])('%s', (_, change, expected, absent) => {
    const args = antigravityArgs({ ...NEW_CHAT, ...change }).join(' ');

    expect(args).toContain(expected);
    if (absent) expect(args).not.toContain(absent);
  });

  it('gives -p an empty prompt so it does not take the next flag as one', () => {
    expect(antigravityArgs(NEW_CHAT).slice(0, 2)).toEqual(['-p', '']);
  });
});

describe('antigravity user message', () => {
  it('wraps the prompt in a stream-json user event', () => {
    expect(JSON.parse(antigravityUserMessage('hi'))).toEqual({
      event: 'user',
      message: { content: 'hi' },
    });
  });
});

describe('antigravity stream-json parser', () => {
  it('maps text, tools, todos and the finished turn from a real run', () => {
    const parser = createAntigravityParser('/private/tmp/agy-rec');
    const items = latestById(
      readFileSync(FIXTURE, 'utf8')
        .split('\n')
        .flatMap((line) => {
          const event = parseJsonLine(line);
          return event ? parser.feed(event) : [];
        }),
    );

    expect(items.map((item) => item.kind)).toEqual([
      'tool',
      'tool',
      'tool',
      'tool',
      'tool',
      'todos',
      'assistant',
      'result',
    ]);
    expect(items.filter((item) => item.kind === 'tool')).toMatchObject([
      { name: 'Bash', summary: 'ls /nonexistent-dir', failed: true },
      {
        name: 'Read',
        summary: 'missing.txt',
        output: 'file does not exist',
        failed: true,
      },
      { name: 'Read', summary: 'notes.txt', failed: false },
      { name: 'Write', summary: 'todo.txt', failed: false },
      { name: 'Edit', summary: 'notes.txt', failed: false },
    ]);
    expect(items.find((item) => item.kind === 'todos')).toMatchObject({
      todos: [
        { text: 'List nonexistent directory', status: 'completed' },
        { text: 'Read missing.txt', status: 'completed' },
        { text: 'Read and update notes.txt', status: 'completed' },
        { text: 'Create todo.txt', status: 'completed' },
      ],
    });
    expect(items.find((item) => item.kind === 'assistant')).toMatchObject({
      text: 'Created [todo.txt](file:///private/tmp/agy-rec/todo.txt) and updated notes.txt.\n',
    });
    expect(items.at(-1)).toMatchObject({ kind: 'result', ok: true, text: '' });
    expect(parser.sessionId()).toBe('3b00e115-0579-4879-b3ed-26e3e5731841');
  });

  it('shows the implementation plan agy writes in plan mode as the plan', () => {
    const planPath = path.join(
      mkdtempSync(path.join(tmpdir(), 'agy-brain-')),
      'implementation_plan.md',
    );
    writeFileSync(planPath, '## Goal\nShip it.');
    const parser = createAntigravityParser('/work');

    const items = parser.feed({
      event: 'step_update',
      step_update: {
        step_index: 2,
        state: 'DONE',
        step_type: 'tool',
        tool_info: { name: 'write_file', parameters: { Path: planPath } },
      },
    });

    expect(items).toMatchObject([
      { kind: 'tool', name: PLAN_TOOL, detail: '## Goal\nShip it.' },
    ]);
  });

  it('reports a failed run with its error', () => {
    const parser = createAntigravityParser('/work');

    const items = parser.feed({
      event: 'result',
      result: {
        conversation_id: '',
        status: 'ERROR',
        response: '',
        error: 'model not found: nope',
      },
    });

    expect(items).toMatchObject([
      { kind: 'result', ok: false, text: 'model not found: nope' },
    ]);
  });
});

describe('parseAntigravityModels', () => {
  it('folds the effort variants of a model into one model', () => {
    expect(
      parseAntigravityModels(
        [
          'gemini-4-hydrogen-high\tGemini 4 Hydrogen (High)',
          'gemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)',
          'gemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)',
          'gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)',
          'gemini-3-flash\tGemini 3 Flash',
        ].join('\n'),
      ),
    ).toEqual([
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        efforts: ['low', 'medium', 'high', 'xhigh'],
      },
      { id: 'gemini-3-flash', label: 'Gemini 3 Flash' },
    ]);
  });

  it('reads each slug and its display name', () => {
    expect(
      parseAntigravityModels('gemini-3-pro\tGemini 3 Pro\ngemini-3-flash\n'),
    ).toEqual([
      { id: 'gemini-3-pro', label: 'Gemini 3 Pro' },
      { id: 'gemini-3-flash', label: 'gemini-3-flash' },
    ]);
  });
});
