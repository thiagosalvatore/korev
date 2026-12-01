import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  PLAN_TOOL,
  type AgentModel,
  type ChatItem,
  type Todo,
  type TodoStatus,
} from '../shared/model';
import {
  claudeToolDetail,
  claudeToolSummary,
  clip,
  DETAIL_MAX_CHARS,
  num,
  OUTPUT_MAX_CHARS,
  record,
  str,
  type JsonRecord,
  type TurnParser,
} from './agent-events';
import type { TurnRequest } from './agents';

const PLAN_MODE = 'plan';
const SUCCESS = 'SUCCESS';
const STEP_EVENT = 'step_update';
const RESULT_EVENT = 'result';
const TEXT_STEP = 'agent_response';
const TOOL_STEP = 'tool';
const TODO_TOOL = 'update_steps';
const WRITE_TOOL = 'write_file';
const PLAN_FILE = 'implementation_plan.md';
const DONE = 'DONE';
const EMPTY_PROMPT = '';
const COMMAND_EXIT_PATTERN = /Command exited with code (\d+)/;
const PATH_FIELDS = { Path: 'file_path' };
const MODEL_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_LABEL_PATTERN = /^(.+) \(([^)]+)\)$/;

const TODO_STATUSES: Record<string, TodoStatus> = {
  done: 'completed',
  in_progress: 'in_progress',
};

const ANTIGRAVITY_TOOLS: Record<
  string,
  { name: string; fields: Record<string, string> }
> = {
  run_command: { name: 'Bash', fields: { CommandLine: 'command' } },
  read_file: { name: 'Read', fields: PATH_FIELDS },
  write_file: { name: 'Write', fields: PATH_FIELDS },
  edit_file: { name: 'Edit', fields: PATH_FIELDS },
};

export function antigravityArgs(request: TurnRequest): string[] {
  const readOnly = request.planMode || request.readOnly;
  const resume = request.resumeId && !request.fork;
  return [
    '-p',
    EMPTY_PROMPT,
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    ...(request.model ? ['--model', modelSlug(request)] : []),
    ...(readOnly ? ['--mode', PLAN_MODE] : ['--dangerously-skip-permissions']),
    ...request.addDirs.flatMap((dir) => ['--add-dir', dir]),
    ...(resume ? ['--conversation', request.resumeId!] : []),
  ];
}

function modelSlug(request: TurnRequest): string {
  return request.effort ? `${request.model}-${request.effort}` : request.model;
}

export function antigravityUserMessage(text: string): string {
  return JSON.stringify({ event: 'user', message: { content: text } });
}

function claudeShapedTool(info: JsonRecord): {
  name: string;
  input: JsonRecord;
} {
  const raw = str(info.name);
  const params = record(info.parameters);
  const known = ANTIGRAVITY_TOOLS[raw];
  if (!known) return { name: raw, input: params };
  const input = Object.fromEntries(
    Object.entries(params).map(([key, value]) => [
      known.fields[key] ?? key,
      value,
    ]),
  );
  return { name: known.name, input };
}

function commandFailed(output: string): boolean {
  const exit = COMMAND_EXIT_PATTERN.exec(output)?.[1];
  return exit !== undefined && exit !== '0';
}

function antigravityTodos(info: JsonRecord): Todo[] {
  const steps = record(info.parameters).steps;
  return (Array.isArray(steps) ? steps : []).map((step) => {
    const entry = record(step);
    return {
      text: str(entry.title),
      status: TODO_STATUSES[str(entry.status)] ?? 'pending',
    };
  });
}

function writtenPlan(step: JsonRecord, info: JsonRecord): string | null {
  const file = str(record(info.parameters).Path);
  const isPlan =
    info.name === WRITE_TOOL &&
    step.state === DONE &&
    path.basename(file) === PLAN_FILE;
  if (!isPlan) return null;
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function claudeShapedStep(
  step: JsonRecord,
  info: JsonRecord,
): { name: string; input: JsonRecord } {
  const plan = writtenPlan(step, info);
  return plan === null
    ? claudeShapedTool(info)
    : { name: PLAN_TOOL, input: { plan } };
}

function toolItem(id: string, step: JsonRecord, cwd: string): ChatItem {
  const info = record(step.tool_info);
  if (info.name === TODO_TOOL)
    return { id, kind: 'todos', todos: antigravityTodos(info) };
  const error = record(info.error);
  const output = str(info.output);
  const { name, input } = claudeShapedStep(step, info);
  return {
    id,
    kind: 'tool',
    name,
    summary: claudeToolSummary(name, input, cwd),
    detail: clip(claudeToolDetail(name, input), DETAIL_MAX_CHARS),
    output: clip(output || str(error.message), OUTPUT_MAX_CHARS),
    failed: Boolean(info.error) || commandFailed(output),
  };
}

function resultItem(result: JsonRecord): ChatItem {
  const ok = result.status === SUCCESS;
  return {
    id: `result:${str(result.conversation_id)}`,
    kind: 'result',
    ok,
    text: ok ? '' : str(result.error) || str(result.status),
    durationMs: null,
    costUsd: null,
  };
}

export function createAntigravityParser(cwd: string): TurnParser {
  let conversation: string | null = null;
  const texts = new Map<string, string>();

  function onStep(step: JsonRecord): ChatItem[] {
    const id = `step:${num(step.step_index)}`;
    switch (step.step_type) {
      case TEXT_STEP: {
        const text = (texts.get(id) ?? '') + str(step.text_delta);
        texts.set(id, text);
        return text ? [{ id, kind: 'assistant', text }] : [];
      }
      case TOOL_STEP:
        return [toolItem(id, step, cwd)];
      default:
        return [];
    }
  }

  return {
    sessionId: () => conversation,
    usage: () => null,
    feed(event) {
      conversation = str(event.conversation_id) || conversation;
      if (event.event === STEP_EVENT) return onStep(record(event.step_update));
      if (event.event === RESULT_EVENT)
        return [resultItem(record(event.result))];
      return [];
    },
  };
}

function parseModelLine(line: string): AgentModel {
  const [id, ...words] = line.split(/\s+/);
  return { id, label: words.join(' ') || id };
}

function effortVariant(
  model: AgentModel,
): { base: AgentModel; effort: string } | null {
  const [, baseLabel, labelEffort] =
    EFFORT_LABEL_PATTERN.exec(model.label) ?? [];
  const effort = labelEffort?.toLowerCase();
  const suffix = `-${effort}`;
  if (!effort || !MODEL_EFFORTS.includes(effort)) return null;
  if (!model.id.endsWith(suffix)) return null;
  return {
    base: { id: model.id.slice(0, -suffix.length), label: baseLabel },
    effort,
  };
}

function byEffortOrder(a: string, b: string): number {
  return MODEL_EFFORTS.indexOf(a) - MODEL_EFFORTS.indexOf(b);
}

export function parseAntigravityModels(stdout: string): AgentModel[] {
  const models = new Map<string, AgentModel>();
  for (const line of stdout.split('\n').map((entry) => entry.trim())) {
    if (!line) continue;
    const model = parseModelLine(line);
    const variant = effortVariant(model);
    if (!variant) {
      models.set(model.id, model);
      continue;
    }
    const efforts = [
      ...(models.get(variant.base.id)?.efforts ?? []),
      variant.effort,
    ].sort(byEffortOrder);
    models.set(variant.base.id, { ...variant.base, efforts });
  }
  return [...models.values()];
}
