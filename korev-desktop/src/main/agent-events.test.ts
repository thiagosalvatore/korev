import { describe, expect, it } from 'vitest';
import type { ChatItem } from '../shared/model';
import { createClaudeParser, createCodexParser } from './agent-events';

const CWD = '/work/basseterre';

function feedAll(
  parser: ReturnType<typeof createClaudeParser>,
  events: object[],
): ChatItem[] {
  const items = new Map<string, ChatItem>();
  for (const event of events) {
    for (const item of parser.feed(event as Record<string, unknown>)) {
      items.set(item.id, item);
    }
  }
  return [...items.values()];
}

describe('Claude stream parser', () => {
  it('streams text, pairs tool calls with results and reports the outcome', () => {
    const parser = createClaudeParser(CWD);
    const items = feedAll(parser, [
      { type: 'system', subtype: 'init', session_id: 'session-1' },
      {
        type: 'stream_event',
        event: { type: 'message_start', message: { id: 'msg-1' } },
      },
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Let me ' },
        },
      },
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'look.' },
        },
      },
      {
        type: 'assistant',
        message: {
          id: 'msg-1',
          content: [
            {
              type: 'tool_use',
              id: 'tool-1',
              name: 'Read',
              input: { file_path: `${CWD}/src/a.ts` },
            },
          ],
        },
      },
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tool-1',
              content: '1\thello',
              is_error: false,
            },
          ],
        },
      },
      {
        type: 'assistant',
        message: {
          id: 'msg-2',
          content: [
            {
              type: 'tool_use',
              id: 'todo-1',
              name: 'TodoWrite',
              input: { todos: [{ content: 'Ship it', status: 'in_progress' }] },
            },
          ],
        },
      },
      {
        type: 'result',
        subtype: 'success',
        is_error: false,
        duration_ms: 1200,
        total_cost_usd: 0.01,
        session_id: 'session-1',
      },
    ]);

    expect(parser.sessionId()).toBe('session-1');
    expect(items).toEqual([
      { id: 'msg-1:0', kind: 'assistant', text: 'Let me look.' },
      {
        id: 'tool-1',
        kind: 'tool',
        name: 'Read',
        summary: 'src/a.ts',
        detail: expect.any(String),
        output: '1\thello',
        failed: false,
      },
      {
        id: 'todo-1',
        kind: 'todos',
        todos: [{ text: 'Ship it', status: 'in_progress' }],
      },
      {
        id: 'result:session-1',
        kind: 'result',
        ok: true,
        text: '',
        durationMs: 1200,
        costUsd: 0.01,
      },
    ]);
  });

  it('tags sub-agent tool calls with their Task and keeps the main stream intact', () => {
    const parser = createClaudeParser(CWD);
    const subagent = { parent_tool_use_id: 'task-1' };
    const items = feedAll(parser, [
      {
        type: 'stream_event',
        event: {
          type: 'message_start',
          message: { id: 'msg-1', usage: { input_tokens: 500 } },
        },
      },
      {
        type: 'assistant',
        message: {
          id: 'msg-1',
          content: [
            {
              type: 'tool_use',
              id: 'task-1',
              name: 'Task',
              input: { description: 'Explore', prompt: 'look around' },
            },
          ],
        },
      },
      {
        ...subagent,
        type: 'stream_event',
        event: {
          type: 'message_start',
          message: { id: 'msg-sub', usage: { input_tokens: 90_000 } },
        },
      },
      {
        ...subagent,
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'sub-agent text' },
        },
      },
      {
        ...subagent,
        type: 'assistant',
        message: {
          id: 'msg-sub',
          content: [
            { type: 'text', text: 'sub-agent text' },
            {
              type: 'tool_use',
              id: 'tool-9',
              name: 'Bash',
              input: { command: 'ls' },
            },
            {
              type: 'tool_use',
              id: 'todo-9',
              name: 'TodoWrite',
              input: { todos: [] },
            },
          ],
        },
      },
      {
        ...subagent,
        type: 'user',
        message: {
          content: [
            { type: 'tool_result', tool_use_id: 'tool-9', content: 'a.ts' },
          ],
        },
      },
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Done.' },
        },
      },
      {
        type: 'result',
        subtype: 'success',
        modelUsage: { 'claude-opus-5-5': { contextWindow: 1_000_000 } },
      },
    ]);

    expect(items).toMatchObject([
      { id: 'task-1', kind: 'tool', name: 'Task' },
      {
        id: 'tool-9',
        kind: 'tool',
        name: 'Bash',
        output: 'a.ts',
        parentToolId: 'task-1',
      },
      { id: 'msg-1:0', kind: 'assistant', text: 'Done.' },
      { kind: 'result', ok: true },
    ]);
    expect(items[0]).not.toHaveProperty('parentToolId');
    expect(parser.usage()?.context?.usedTokens).toBe(500);
  });

  it('reports a failed turn with its message', () => {
    const items = feedAll(createClaudeParser(CWD), [
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        result: 'Credit balance too low',
      },
    ]);
    expect(items).toMatchObject([
      { kind: 'result', ok: false, text: 'Credit balance too low' },
    ]);
  });

  it('reports the context fill of the last call and the plan limits', () => {
    const parser = createClaudeParser(CWD);
    const usage = (input: number, output: number) => ({
      input_tokens: input,
      cache_creation_input_tokens: 1_000,
      cache_read_input_tokens: 10_000,
      output_tokens: output,
    });
    feedAll(parser, [
      {
        type: 'stream_event',
        event: {
          type: 'message_start',
          message: { id: 'msg-1', usage: usage(5, 1) },
        },
      },
      {
        type: 'stream_event',
        event: { type: 'message_delta', usage: usage(5, 200) },
      },
      {
        type: 'stream_event',
        event: {
          type: 'message_start',
          message: { id: 'msg-2', usage: usage(300, 1) },
        },
      },
      {
        type: 'stream_event',
        event: { type: 'message_delta', usage: usage(300, 700) },
      },
      {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'allowed',
          rateLimitType: 'five_hour',
          unifiedWindows: {
            five_hour: { utilization: 0.28, resetsAt: 1_791_370_800 },
            seven_day: { utilization: 0.4, resetsAt: 1_791_457_200 },
          },
        },
      },
      {
        type: 'result',
        subtype: 'success',
        modelUsage: {
          'claude-haiku-4-5': { contextWindow: 200_000 },
          'claude-opus-5-5': { contextWindow: 1_000_000 },
        },
      },
    ]);

    expect(parser.usage()).toEqual({
      context: { usedTokens: 12_000, windowTokens: 1_000_000 },
      limits: [
        { label: '5-hour limit', usedPercent: 28, resetsAt: 1_791_370_800_000 },
        { label: 'Weekly limit', usedPercent: 40, resetsAt: 1_791_457_200_000 },
      ],
      limitedUntil: null,
    });
  });

  it('reports when a rejected usage limit resets', () => {
    const parser = createClaudeParser(CWD);
    feedAll(parser, [
      {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'five_hour',
          resetsAt: 1_791_370_800,
        },
      },
    ]);

    expect(parser.usage()?.limitedUntil).toBe(1_791_370_800_000);
  });

  it('reports a /compact and the context it leaves', () => {
    const parser = createClaudeParser(CWD);
    const items = feedAll(parser, [
      {
        type: 'system',
        subtype: 'compact_boundary',
        uuid: 'boundary-1',
        compact_metadata: {
          trigger: 'manual',
          pre_tokens: 33_535,
          post_tokens: 9_332,
        },
      },
      {
        type: 'user',
        isReplay: true,
        message: {
          role: 'user',
          content: '<local-command-stdout>Compacted</local-command-stdout>',
        },
      },
      {
        type: 'result',
        subtype: 'success',
        local_command: 'compact',
        modelUsage: { 'claude-haiku-5-5': { contextWindow: 1_000_000 } },
      },
    ]);

    expect(items).toMatchObject([
      { id: 'compact:boundary-1', kind: 'notice' },
      { kind: 'result', ok: true },
    ]);
    expect(parser.usage()?.context).toEqual({
      usedTokens: 9_332,
      windowTokens: 1_000_000,
    });
  });

  it('shows what a local command like /compact replies', () => {
    const items = feedAll(createClaudeParser(CWD), [
      {
        type: 'result',
        subtype: 'success',
        local_command: 'compact',
        result: 'Not enough messages to compact.',
        uuid: 'result-1',
      },
    ]);

    expect(items).toMatchObject([
      { kind: 'notice', text: 'Not enough messages to compact.' },
      { kind: 'result', ok: true },
    ]);
  });

  it('has no context fill when the stream carries no usage', () => {
    const parser = createClaudeParser(CWD);
    feedAll(parser, [{ type: 'result', subtype: 'success' }]);

    expect(parser.usage()).toEqual({
      context: null,
      limits: [],
      limitedUntil: null,
    });
  });
});

describe('Codex JSON parser', () => {
  it('maps thread, commands, messages and turn completion', () => {
    const parser = createCodexParser(CWD);
    const items = feedAll(parser, [
      { type: 'thread.started', thread_id: 'thread-1' },
      {
        type: 'item.started',
        item: {
          id: 'item_0',
          type: 'command_execution',
          command: 'npm test',
          status: 'in_progress',
        },
      },
      {
        type: 'item.completed',
        item: {
          id: 'item_0',
          type: 'command_execution',
          command: 'npm test',
          aggregated_output: 'fail',
          exit_code: 1,
          status: 'completed',
        },
      },
      {
        type: 'item.completed',
        item: { id: 'item_1', type: 'agent_message', text: 'Tests fail.' },
      },
      { type: 'turn.completed', usage: {} },
    ]);
    expect(parser.sessionId()).toBe('thread-1');
    expect(items).toEqual([
      {
        id: 'item_0',
        kind: 'tool',
        name: 'Bash',
        summary: 'npm test',
        detail: 'npm test',
        output: 'fail',
        failed: true,
      },
      { id: 'item_1', kind: 'assistant', text: 'Tests fail.' },
      {
        id: 'result:1',
        kind: 'result',
        ok: true,
        text: '',
        durationMs: null,
        costUsd: null,
      },
    ]);
  });
});
