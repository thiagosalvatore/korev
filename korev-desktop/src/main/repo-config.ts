import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseToml, stringify as stringifyToml } from 'smol-toml';
import type {
  PromptKind,
  RepoConfig,
  RepoPrompts,
  Result,
} from '../shared/model';
import {
  PROMPT_KINDS,
  isTable,
  table,
  REPO_SETTING_KEYS,
  REPO_SETTINGS,
  type AppRepoSettings,
  type GlobalRepoDefaults,
  type RepoLayer,
  type RepoSettingDef,
  type RepoSettingKey,
  type RepoSettingValues,
  type RepoSettingsPatch,
  type RepoSettingsView,
  type Table,
} from '../shared/repo-settings';

export {
  flag,
  poolSize,
  table,
  text,
  type AppRepoSettings,
  type Table,
} from '../shared/repo-settings';

const SHARED_SETTINGS_FILE = '.korev/settings.toml';
const LOCAL_SETTINGS_FILE = '.korev/settings.local.toml';
const CONDUCTOR_SHARED_SETTINGS_FILE = '.conductor/settings.toml';
const CONDUCTOR_LOCAL_SETTINGS_FILE = '.conductor/settings.local.toml';
const KOREV_JSON_FILE = 'korev.json';
const LAYER_FILES: Partial<Record<RepoLayer, string>> = {
  'settings.local.toml': LOCAL_SETTINGS_FILE,
  'settings.toml': SHARED_SETTINGS_FILE,
  conductor: CONDUCTOR_SHARED_SETTINGS_FILE,
};
const PORT_OFFSET = /\$\(\(\s*KOREV_PORT\s*\+\s*(\d)\s*\)\)/g;
const PORT_VARIABLE = /\$\{?KOREV_PORT\}?/g;

export interface RepoConfigFiles {
  sharedToml: string | null;
  localToml: string | null;
  conductorSharedToml: string | null;
  conductorLocalToml: string | null;
}

interface FileLayer {
  layer: RepoLayer;
  own: Table;
  merged: Table;
}

export function parseTomlSafely(source: string | null): Table | null {
  if (source === null) return null;
  try {
    return parseToml(source) as Table;
  } catch {
    return null;
  }
}

function deepMerge(base: Table, override: Table): Table {
  const merged: Table = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const existing = merged[key];
    merged[key] =
      isTable(existing) && isTable(value) ? deepMerge(existing, value) : value;
  }
  return merged;
}

function valueAt(settings: Table, dottedPath: string): unknown {
  return dottedPath
    .split('.')
    .reduce<unknown>(
      (node, key) => (isTable(node) ? node[key] : undefined),
      settings,
    );
}

function withoutOverriddenChecks(shared: Table, local: Table): Table {
  const own = table(local.workflow);
  if (own.check === undefined || own.checks !== undefined) return shared;
  const { checks: _overridden, ...workflow } = table(shared.workflow);
  return { ...shared, workflow };
}

function filePair(
  sharedToml: string | null,
  localToml: string | null,
  sharedLayer: RepoLayer,
  localLayer: RepoLayer,
): FileLayer[] | null {
  const shared = parseTomlSafely(sharedToml);
  const local = parseTomlSafely(localToml);
  if (!shared && !local) return null;
  const localLayers = local
    ? [
        {
          layer: localLayer,
          own: local,
          merged: deepMerge(
            withoutOverriddenChecks(shared ?? {}, local),
            local,
          ),
        },
      ]
    : [];
  const sharedLayers = shared
    ? [{ layer: sharedLayer, own: shared, merged: shared }]
    : [];
  return [...localLayers, ...sharedLayers];
}

function fileLayers(files: RepoConfigFiles): FileLayer[] {
  return (
    filePair(
      files.sharedToml,
      files.localToml,
      'settings.toml',
      'settings.local.toml',
    ) ??
    filePair(
      files.conductorSharedToml,
      files.conductorLocalToml,
      'conductor',
      'conductor',
    ) ??
    []
  );
}

function resolveSetting<T>(
  def: RepoSettingDef<T>,
  layers: FileLayer[],
  app: AppRepoSettings,
  globals: GlobalRepoDefaults,
): { value: T; layer: RepoLayer } {
  const fileLayer = layers.find(
    ({ own }) => def.fromToml(valueAt(own, def.toml)) !== undefined,
  );
  if (fileLayer)
    return {
      value: def.fromToml(valueAt(fileLayer.merged, def.toml)) as T,
      layer: fileLayer.layer,
    };
  const appValue = def.fromApp(app);
  if (appValue !== undefined) return { value: appValue, layer: 'app' };
  if (def.fromGlobal)
    return { value: def.fromGlobal(globals), layer: 'global' };
  return { value: def.default, layer: 'default' };
}

function promptsFrom(values: Record<string, unknown>): RepoPrompts {
  return Object.fromEntries(
    PROMPT_KINDS.flatMap((kind: PromptKind) => {
      const prompt = values[`prompts.${kind}`];
      return prompt ? [[kind, prompt]] : [];
    }),
  );
}

export function resolveRepoConfig(
  app: AppRepoSettings,
  files: RepoConfigFiles,
  globals: GlobalRepoDefaults,
): RepoConfig {
  const layers = fileLayers(files);
  const values: Record<string, unknown> = {};
  const sources = {} as Record<RepoSettingKey, RepoLayer>;
  for (const key of REPO_SETTING_KEYS) {
    const def = REPO_SETTINGS[key] as RepoSettingDef<unknown>;
    const resolved = resolveSetting(def, layers, app, globals);
    values[key] = resolved.value;
    sources[key] = resolved.layer;
  }
  const settings = values as RepoSettingValues;
  return { ...settings, prompts: promptsFrom(values), sources };
}

async function readOptional(dir: string, file: string): Promise<string | null> {
  return readFile(path.join(dir, file), 'utf8').catch(() => null);
}

async function readRepoFiles(dir: string): Promise<RepoConfigFiles> {
  const [sharedToml, localToml, conductorSharedToml, conductorLocalToml] =
    await Promise.all(
      [
        SHARED_SETTINGS_FILE,
        LOCAL_SETTINGS_FILE,
        CONDUCTOR_SHARED_SETTINGS_FILE,
        CONDUCTOR_LOCAL_SETTINGS_FILE,
      ].map((file) => readOptional(dir, file)),
    );
  return { sharedToml, localToml, conductorSharedToml, conductorLocalToml };
}

export async function loadRepoConfig(
  repo: AppRepoSettings & { path: string },
  globals: GlobalRepoDefaults,
): Promise<RepoConfig> {
  return resolveRepoConfig(repo, await readRepoFiles(repo.path), globals);
}

export async function loadRepoSettingsView(
  repo: AppRepoSettings & { path: string },
  globals: GlobalRepoDefaults,
): Promise<RepoSettingsView> {
  const files = await readRepoFiles(repo.path);
  const korevJson = await readOptional(repo.path, KOREV_JSON_FILE);
  return {
    ...resolveRepoConfig(repo, files, globals),
    korevJson: korevJson !== null,
    commentsInSettingsFile: files.sharedToml?.includes('#') ?? false,
  };
}

export function repoSettingsFile(
  repoPath: string,
  layer: RepoLayer,
): string | null {
  const file = LAYER_FILES[layer];
  return file ? path.join(repoPath, file) : null;
}

export function applyRepoSettings(
  repo: AppRepoSettings,
  patch: RepoSettingsPatch,
): void {
  for (const [key, value] of Object.entries(patch)) {
    const def = REPO_SETTINGS[key as RepoSettingKey] as RepoSettingDef<unknown>;
    def.toApp(repo, value ?? undefined);
  }
}

function tomlEntries(patch: RepoSettingsPatch): Record<string, unknown> {
  return Object.assign(
    {},
    ...Object.entries(patch).map(([key, value]) => {
      const def = REPO_SETTINGS[
        key as RepoSettingKey
      ] as RepoSettingDef<unknown>;
      const stored = value ?? undefined;
      return def.toToml?.(stored) ?? { [def.toml]: stored };
    }),
  );
}

function setAt(settings: Table, dottedPath: string, value: unknown): void {
  const keys = dottedPath.split('.');
  const leaf = keys.pop() as string;
  let node = settings;
  for (const key of keys) {
    if (!isTable(node[key])) node[key] = {};
    node = node[key] as Table;
  }
  if (value === undefined || value === null || value === '') delete node[leaf];
  else node[leaf] = value;
}

async function writeSettingsFile(
  repoPath: string,
  entries: Record<string, unknown>,
): Promise<Result> {
  const source = await readOptional(repoPath, SHARED_SETTINGS_FILE);
  const settings = source === null ? {} : parseTomlSafely(source);
  if (!settings)
    return {
      ok: false,
      message: `${SHARED_SETTINGS_FILE} is not valid TOML. Fix it, then save again.`,
    };
  for (const [dottedPath, value] of Object.entries(entries))
    setAt(settings, dottedPath, value);
  const file = path.join(repoPath, SHARED_SETTINGS_FILE);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, stringifyToml(settings) + '\n');
  return { ok: true, value: undefined };
}

export function saveRepoFile(
  repoPath: string,
  patch: RepoSettingsPatch,
): Promise<Result> {
  return writeSettingsFile(repoPath, tomlEntries(patch));
}

export async function convertKorevJson(repoPath: string): Promise<Result> {
  const source = await readOptional(repoPath, KOREV_JSON_FILE);
  let json: Table;
  try {
    json = table(JSON.parse(source ?? ''));
  } catch {
    return { ok: false, message: `${KOREV_JSON_FILE} is not valid JSON.` };
  }
  const scripts = table(json.scripts);
  const entries = {
    'scripts.setup': scripts.setup,
    'scripts.archive': scripts.archive,
    'scripts.run': scripts.run,
    'scripts.run_mode': json.runScriptMode,
    worktree_pool_size: json.worktreePoolSize,
  };
  return writeSettingsFile(
    repoPath,
    Object.fromEntries(
      Object.entries(entries).filter(([, value]) => value !== undefined),
    ),
  );
}

export function expandPort(template: string, port: number): string {
  return template
    .replace(PORT_OFFSET, (_match, offset: string) =>
      String(port + Number(offset)),
    )
    .replace(PORT_VARIABLE, String(port));
}

export function withPrompt(base: string, extra: string | undefined): string {
  return extra?.trim()
    ? `${base}\n\nAdditional instructions for this repository:\n${extra.trim()}`
    : base;
}
