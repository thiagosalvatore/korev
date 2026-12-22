export type SyncSide = 'mine' | 'github';

export interface SyncConflict {
  file: string;
  mine: string | null;
  github: string | null;
}

export interface TeamSync {
  repo: string;
  versions: Record<string, string>;
  conflicts: SyncConflict[];
  syncedAt: string | null;
  problem: string | null;
}

type Versions = Record<string, string>;

export type SyncStep =
  | { kind: 'same' | 'push' | 'pull'; file: string }
  | ({ kind: 'conflict' } & SyncConflict);

export function syncSteps(
  before: Versions,
  mine: Versions,
  github: Versions,
): SyncStep[] {
  const files = new Set([before, mine, github].flatMap(Object.keys));
  return [...files].sort().map((file) => {
    const [old, here, there] = [before, mine, github].map((versions) =>
      Object.hasOwn(versions, file) ? versions[file] : null,
    );
    if (here === there) return { kind: 'same', file };
    if (here === old) return { kind: 'pull', file };
    if (there === old) return { kind: 'push', file };
    return { kind: 'conflict', file, mine: here, github: there };
  });
}

export function versionsAfterChoice(
  before: Versions,
  { file, mine, github }: SyncConflict,
  keep: SyncSide,
): Versions {
  const { [file]: _, ...others } = before;
  const losing = keep === 'mine' ? github : mine;
  return losing === null ? others : { ...others, [file]: losing };
}
