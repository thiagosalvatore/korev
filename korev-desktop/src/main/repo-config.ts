import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import type { PromptKind, RepoConfig, RepoPrompts } from '../shared/model';
import {
  PROMPT_KINDS,
  isTable,
  REPO_SETTING_KEYS,
  REPO_SETTINGS,
  type AppRepoSettings,
  type GlobalRepoDefaults,
  type RepoLayer,
  type RepoSettingDef,
  type RepoSettingKey,
  type RepoSettingValues,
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
          merged: deepMerge(shared ?? {}, local),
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

export async function loadRepoConfig(
  repo: AppRepoSettings & { path: string },
  globals: GlobalRepoDefaults,
): Promise<RepoConfig> {
  const [sharedToml, localToml, conductorSharedToml, conductorLocalToml] =
    await Promise.all(
      [
        SHARED_SETTINGS_FILE,
        LOCAL_SETTINGS_FILE,
        CONDUCTOR_SHARED_SETTINGS_FILE,
        CONDUCTOR_LOCAL_SETTINGS_FILE,
      ].map((file) => readOptional(repo.path, file)),
    );
  return resolveRepoConfig(
    repo,
    { sharedToml, localToml, conductorSharedToml, conductorLocalToml },
    globals,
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
