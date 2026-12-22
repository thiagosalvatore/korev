import { parseUnifiedDiff, type DiffRow } from './diff';
import type { FileChange, FileStatus, Result } from './model';

export const EXPLAINER_FENCE = 'korev-explainer';
export const RISK_LEVELS = ['high', 'medium', 'low'] as const;
export const DEFAULT_BRIEFING_FOCUS = [
  'Architectural decisions',
  'Scalability',
  'Clean code',
  'DRY',
  'Edge cases and error handling',
  'Tests',
  'Security',
].join(', ');
export const SYSTEM_BRIEFING_LANGUAGE = '';

export type RiskLevel = (typeof RISK_LEVELS)[number];

export type ExplainerTarget =
  | { kind: 'pr'; repoId: string; number: number }
  | { kind: 'workspace'; workspaceId: string }
  | { kind: 'mission'; missionId: string };

export type ExplainerStatus = 'writing' | 'ready' | 'failed';

export interface StackLayer {
  number: number;
  title: string;
  url: string;
}

export interface MissionPart {
  workspaceId: string;
  repoId: string;
  title: string;
}

export interface ExplainerRef {
  target: ExplainerTarget;
  title: string;
  url: string | null;
  author: string | null;
  stack?: StackLayer[];
  parts?: MissionPart[];
  revision: string;
  status: ExplainerStatus;
  error?: string;
}

export interface CodeChange {
  file: string;
  startLine?: number;
  endLine?: number;
}

export interface TourStep {
  title: string;
  explanation: string;
  why: string;
  changes: CodeChange[];
  pr?: number;
  part?: number;
}

export interface LayerSummary {
  pr: number;
  summary: string;
}

export interface Risk {
  level: RiskLevel;
  title: string;
  explanation: string;
  file?: string;
  part?: number;
}

export interface BriefingChapter {
  focus: string;
  script: string;
  file?: string;
}

export interface Briefing {
  overview: string;
  howItWorks: string;
  toOwnIt: string;
  chapters: BriefingChapter[];
  outro: string;
  language?: string;
}

export interface BriefingTrack {
  title: string;
  text: string;
  file?: string;
}

export interface RoutineFile {
  file: string;
  reason: string;
  part?: number;
}

export interface ExplainerContent {
  headline: string;
  summary: string;
  before: string;
  after: string;
  flow: { label: string; detail: string }[];
  tour: TourStep[];
  risks: Risk[];
  questions: string[];
  routine: RoutineFile[];
  glossary: { term: string; meaning: string }[];
  layers?: LayerSummary[];
  briefing?: Briefing;
}

export interface Explainer {
  ref: ExplainerRef;
  content: ExplainerContent | null;
  patch: string;
  writtenAt?: string;
  latestRevision: string | null;
}

export interface ExplainerOpened {
  sessionId: string;
  askChatId: string | null;
}

export interface FilePatch {
  path: string;
  deleted: boolean;
  patch: string;
  pr: number | null;
  part: number | null;
}

export interface LayerPatch {
  number: number;
  title: string;
  patch: string;
}

type Json = Record<string, unknown>;

const PART_NUMBER = 'the number of a part of the mission';

class ShapeError extends Error {}

function record(value: unknown, at: string): Json {
  if (value && typeof value === 'object' && !Array.isArray(value))
    return value as Json;
  throw new ShapeError(`${at} must be an object`);
}

function text(value: unknown, at: string): string {
  if (typeof value === 'string') return value;
  throw new ShapeError(`${at} must be text`);
}

function optionalText(value: unknown, at: string): string | undefined {
  return value === undefined || value === null ? undefined : text(value, at);
}

function optionalLine(value: unknown, at: string): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (Number.isInteger(value) && (value as number) > 0) return value as number;
  throw new ShapeError(`${at} must be a line number`);
}

function list<T>(
  value: unknown,
  at: string,
  read: (entry: unknown, at: string) => T,
): T[] {
  if (!Array.isArray(value)) throw new ShapeError(`${at} must be a list`);
  return value.map((entry, index) => read(entry, `${at}[${index}]`));
}

function riskLevel(value: unknown, at: string): RiskLevel {
  const level = RISK_LEVELS.find((entry) => entry === value);
  if (level) return level;
  throw new ShapeError(`${at} must be one of ${RISK_LEVELS.join(', ')}`);
}

function codeChange(value: unknown, at: string): CodeChange {
  const entry = record(value, at);
  const change: CodeChange = { file: text(entry.file, `${at}.file`) };
  const startLine = optionalLine(entry.startLine, `${at}.startLine`);
  const endLine = optionalLine(entry.endLine, `${at}.endLine`);
  if (startLine !== undefined) change.startLine = startLine;
  if (endLine !== undefined) change.endLine = endLine;
  return change;
}

function optionalNumber(
  value: unknown,
  at: string,
  what = 'a pull request number',
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (Number.isInteger(value)) return value as number;
  throw new ShapeError(`${at} must be ${what}`);
}

function tourStep(value: unknown, at: string): TourStep {
  const entry = record(value, at);
  const step: TourStep = {
    title: text(entry.title, `${at}.title`),
    explanation: text(entry.explanation, `${at}.explanation`),
    why: text(entry.why, `${at}.why`),
    changes: list(entry.changes, `${at}.changes`, codeChange),
  };
  const pr = optionalNumber(entry.pr, `${at}.pr`);
  if (pr !== undefined) step.pr = pr;
  const part = optionalNumber(entry.part, `${at}.part`, PART_NUMBER);
  if (part !== undefined) step.part = part;
  return step;
}

function layerSummary(value: unknown, at: string): LayerSummary {
  const entry = record(value, at);
  const pr = optionalNumber(entry.pr, `${at}.pr`);
  if (pr === undefined)
    throw new ShapeError(`${at}.pr must be a pull request number`);
  return { pr, summary: text(entry.summary, `${at}.summary`) };
}

function risk(value: unknown, at: string): Risk {
  const entry = record(value, at);
  const parsed: Risk = {
    level: riskLevel(entry.level, `${at}.level`),
    title: text(entry.title, `${at}.title`),
    explanation: text(entry.explanation, `${at}.explanation`),
  };
  const file = optionalText(entry.file, `${at}.file`);
  if (file) parsed.file = file;
  const part = optionalNumber(entry.part, `${at}.part`, PART_NUMBER);
  if (part !== undefined) parsed.part = part;
  return parsed;
}

function routineFile(value: unknown, at: string): RoutineFile {
  const entry = record(value, at);
  const parsed: RoutineFile = {
    file: text(entry.file, `${at}.file`),
    reason: text(entry.reason, `${at}.reason`),
  };
  const part = optionalNumber(entry.part, `${at}.part`, PART_NUMBER);
  if (part !== undefined) parsed.part = part;
  return parsed;
}

function spoken(value: unknown, at: string): string {
  const said = text(value, at);
  if (said.trim()) return said;
  throw new ShapeError(`${at} must not be empty`);
}

function briefingChapter(value: unknown, at: string): BriefingChapter {
  const entry = record(value, at);
  const chapter: BriefingChapter = {
    focus: spoken(entry.focus, `${at}.focus`),
    script: spoken(entry.script, `${at}.script`),
  };
  const file = optionalText(entry.file, `${at}.file`);
  if (file) chapter.file = file;
  return chapter;
}

function briefing(value: unknown): Briefing {
  const entry = record(value, 'briefing');
  return {
    overview: spoken(entry.overview, 'briefing.overview'),
    howItWorks: spoken(entry.howItWorks, 'briefing.howItWorks'),
    toOwnIt: spoken(entry.toOwnIt, 'briefing.toOwnIt'),
    chapters: list(entry.chapters, 'briefing.chapters', briefingChapter),
    outro: spoken(entry.outro, 'briefing.outro'),
  };
}

function pair<K extends string, V extends string>(key: K, value: V) {
  return (entry: unknown, at: string) => {
    const fields = record(entry, at);
    return {
      [key]: text(fields[key], `${at}.${key}`),
      [value]: text(fields[value], `${at}.${value}`),
    } as Record<K | V, string>;
  };
}

function content(value: unknown): ExplainerContent {
  const root = record(value, 'explanation');
  const tour = list(root.tour, 'tour', tourStep);
  if (!tour.length) throw new ShapeError('tour must have at least one step');
  const parsed: ExplainerContent = {
    headline: text(root.headline, 'headline'),
    summary: text(root.summary, 'summary'),
    before: text(root.before, 'before'),
    after: text(root.after, 'after'),
    flow: list(root.flow, 'flow', pair('label', 'detail')),
    tour,
    risks: list(root.risks, 'risks', risk),
    questions: list(root.questions, 'questions', text),
    routine: list(root.routine, 'routine', routineFile),
    glossary: list(root.glossary, 'glossary', pair('term', 'meaning')),
    briefing: briefing(root.briefing),
  };
  if (root.layers !== undefined && root.layers !== null)
    parsed.layers = list(root.layers, 'layers', layerSummary);
  return parsed;
}

export function briefingTrack(briefing: Briefing): BriefingTrack[] {
  return [
    { title: 'What this PR does', text: briefing.overview },
    { title: 'How it works', text: briefing.howItWorks },
    { title: 'What you need to know to own it', text: briefing.toOwnIt },
    ...briefing.chapters.map((chapter) => ({
      title: chapter.focus,
      text: chapter.script,
      file: chapter.file,
    })),
    { title: 'Wrap-up', text: briefing.outro },
  ];
}

function fencePattern(fence: string): RegExp {
  return new RegExp(`\`\`\`${fence}[^\\n]*\\n([\\s\\S]*?)\\n\`\`\``, 'g');
}

const FENCE_PATTERN = fencePattern(EXPLAINER_FENCE);

export function lastFencedBlock(reply: string, fence: string): string | null {
  return [...reply.matchAll(fencePattern(fence))].at(-1)?.[1] ?? null;
}

export function explainerBlock(reply: string): string | null {
  return lastFencedBlock(reply, EXPLAINER_FENCE);
}

export function withoutExplainerBlocks(reply: string): string {
  return reply.replace(FENCE_PATTERN, '').trim();
}

export function hasExplainerBlock(reply: string): boolean {
  return explainerBlock(reply) !== null;
}

export function parseExplainer(reply: string): Result<ExplainerContent> {
  const block = explainerBlock(reply);
  if (block === null)
    return {
      ok: false,
      message: `The reply has no \`\`\`${EXPLAINER_FENCE} block`,
    };
  try {
    return { ok: true, value: content(JSON.parse(block)) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, message };
  }
}

const FILE_HEADER = /^diff --git a\/(.+) b\/(.+)$/;
const NEW_PATH = /^\+\+\+ b\/(.+?)\t?$/m;
const QUOTED_HEADER = /^(diff --git|---|\+\+\+) .*"[ab]\/.*$/gm;
const QUOTED_PATH = /"((?:[^"\\]|\\.)*)"/g;
const PATH_ESCAPE = /\\(?:([0-7]{3})|(.))/g;
const DELETED_FILE = /^deleted file mode/m;
const ADDED_FILE = /^new file mode/m;

const FILE_OR_SECTION = /^(?=diff --git |### Pull request #|### Part \d)/m;
const LAYER_HEADER = /^### Pull request #(\d+)/;
const PART_HEADER = /^### Part (\d+)/;

function unquotePath(quoted: string): string {
  const percentEncoded = quoted
    .replace(/%/g, '%25')
    .replace(PATH_ESCAPE, (_, octal?: string, char?: string) =>
      octal
        ? `%${parseInt(octal, 8).toString(16).padStart(2, '0')}`
        : (char ?? ''),
    );
  try {
    return decodeURIComponent(percentEncoded);
  } catch {
    return quoted;
  }
}

function withPlainPaths(patch: string): string {
  return patch.replace(QUOTED_HEADER, (header) =>
    header.replace(QUOTED_PATH, (_, path: string) => unquotePath(path)),
  );
}

function filePatch(
  patch: string,
  pr: number | null,
  part: number | null,
): FilePatch {
  const header = FILE_HEADER.exec(patch.split('\n', 1)[0]);
  const deleted = DELETED_FILE.test(patch);
  const path = NEW_PATH.exec(patch)?.[1] ?? header?.[2] ?? '';
  return { path, deleted, patch, pr, part };
}

export function stackPatch(layers: LayerPatch[]): string {
  return layers
    .map(
      (layer) =>
        `### Pull request #${layer.number}: ${layer.title}\n${layer.patch}`,
    )
    .join('\n');
}

export function missionPatch(
  parts: { title: string; patch: string }[],
): string {
  return parts
    .map(
      ({ title, patch }, index) => `### Part ${index + 1}: ${title}\n${patch}`,
    )
    .join('\n');
}

export function changedFiles(patch: string): FilePatch[] {
  let pr: number | null = null;
  let partNumber: number | null = null;
  const files: FilePatch[] = [];
  for (const part of withPlainPaths(patch).split(FILE_OR_SECTION)) {
    const layer = LAYER_HEADER.exec(part);
    const missionPart = PART_HEADER.exec(part);
    if (layer) pr = Number(layer[1]);
    else if (missionPart) partNumber = Number(missionPart[1]);
    else if (part.startsWith('diff --git '))
      files.push(filePatch(part, pr, partNumber));
  }
  return files;
}

export function fileChangeOf(
  file: FilePatch,
  patch: string = file.patch,
): FileChange {
  const rows = parseUnifiedDiff(patch);
  const count = (type: DiffRow['type']) =>
    rows.filter((row) => row.type === type).length;
  const added = ADDED_FILE.test(file.patch);
  const status: FileStatus = file.deleted ? 'D' : added ? 'A' : 'M';
  return {
    path: file.path,
    status,
    additions: count('add'),
    deletions: count('del'),
  };
}

export interface PatchSection {
  pr?: number;
  part?: number;
}

export function findFilePatch(
  files: FilePatch[],
  path: string,
  { pr, part }: PatchSection = {},
): FilePatch | undefined {
  const inFile = (file: FilePatch) => file.path === path;
  const inSection = (file: FilePatch) =>
    part === undefined ? file.pr === pr : file.part === part;
  return (
    files.findLast((file) => inFile(file) && inSection(file)) ??
    files.findLast(inFile)
  );
}

function fileLabel({ path, part }: FilePatch): string {
  return part === null ? path : `${path} (part ${part})`;
}

export function uncoveredFiles(
  content: ExplainerContent,
  patch: string,
): string[] {
  const files = changedFiles(patch);
  const named = [
    ...content.tour.flatMap((step) =>
      step.changes.map(({ file }) => findFilePatch(files, file, step)),
    ),
    ...content.routine.map((entry) => findFilePatch(files, entry.file, entry)),
  ];
  const explained = new Set(named.flatMap((file) => file ?? []).map(fileLabel));
  return [...new Set(files.map(fileLabel))].filter(
    (label) => !explained.has(label),
  );
}

export function explainedWorkspaceIds({
  target,
  parts = [],
}: Pick<ExplainerRef, 'target' | 'parts'>): string[] {
  if (target.kind !== 'mission') return [];
  return [target.missionId, ...parts.map(({ workspaceId }) => workspaceId)];
}

function hunks(rows: DiffRow[]): DiffRow[][] {
  const groups: DiffRow[][] = [];
  for (const row of rows) {
    if (row.type === 'hunk' || !groups.length) groups.push([]);
    groups[groups.length - 1].push(row);
  }
  return groups;
}

export function hunksForChange(file: FilePatch, change: CodeChange): DiffRow[] {
  const rows = parseUnifiedDiff(file.patch);
  if (change.startLine === undefined) return rows;
  const start = change.startLine;
  const end = Math.max(change.endLine ?? start, start);
  const cited = (row: DiffRow) => {
    const line = file.deleted ? row.oldLine : row.newLine;
    return line !== null && line >= start && line <= end;
  };
  return hunks(rows)
    .filter((hunk) => hunk.some(cited))
    .flat();
}

const HUNK_START = /^(?=@@ )/m;

export function citedPatch(file: FilePatch, changes: CodeChange[]): string {
  const [header, ...hunks] = file.patch.split(HUNK_START);
  const cited = hunks.filter((patch) =>
    changes.some((change) => hunksForChange({ ...file, patch }, change).length),
  );
  return [header, ...(cited.length ? cited : hunks)].join('');
}

const PR_URL = /github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/;

export function parsePrUrl(
  url: string,
): { owner: string; repo: string; number: number } | null {
  const match = PR_URL.exec(url);
  if (!match) return null;
  return { owner: match[1], repo: match[2], number: Number(match[3]) };
}
