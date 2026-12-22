import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { nodeFileSystem, type FileSystem } from './file-system';
import { openStore } from './store';

function fileSystemWith(state: unknown): FileSystem {
  return {
    read: async () => Buffer.from(JSON.stringify(state)),
    writeAtomic: async () => undefined,
    append: async () => undefined,
    remove: async () => undefined,
    link: async () => undefined,
    makeDir: async () => undefined,
  };
}

describe('openStore', () => {
  it('keeps a copy of the saved state when it holds settings this version does not know', async () => {
    const written: string[] = [];
    const open = (settings: object) =>
      openStore(
        {
          ...fileSystemWith({ settings }),
          writeAtomic: async (file) => void written.push(file),
        },
        '/user-data',
        '/home',
      );
    await open({ theme: 'dark' });
    expect(written).toEqual([]);
    await open({ theme: 'dark', wideChat: true });
    expect(written).toEqual(['/user-data/korev-state.backup.json']);
  });

  it('turns a saved single run script into a named run script list', async () => {
    const store = await openStore(
      fileSystemWith({
        repos: [
          { id: 'a', scripts: { run: 'npm start' } },
          { id: 'b', scripts: { run: '  ' } },
        ],
      }),
      '/user-data',
      '/home',
    );
    expect(store.state.repos.map((repo) => repo.scripts.run)).toEqual([
      [{ name: 'run', command: 'npm start' }],
      [],
    ]);
  });

  it('knows that the cost of older turns is missing', async () => {
    const sessions = [{ agentSessionId: 'one' }];
    const store = await openStore(
      fileSystemWith({
        workspaces: [{ sessions }, { sessions, costUsd: 2 }, { sessions: [] }],
      }),
      '/user-data',
      '/home',
    );
    expect(
      store.state.workspaces.map(({ costIsPartial }) => costIsPartial),
    ).toEqual([true, false, false]);
  });

  it('treats a workspace saved before linked lanes as not awaiting one', async () => {
    const store = await openStore(
      fileSystemWith({ workspaces: [{ sessions: [] }] }),
      '/user-data',
      '/home',
    );
    expect(store.state.workspaces[0].awaitsLane).toBe(false);
  });

  it('marks a worker that was running when Korev quit as interrupted', async () => {
    const store = await openStore(
      fileSystemWith({
        runs: [
          {
            tasks: [
              { id: 't1', status: 'dispatched' },
              { id: 't2', status: 'completed' },
            ],
          },
        ],
      }),
      '/user-data',
      '/home',
    );
    expect(store.state.runs[0].tasks.map((task) => task.status)).toEqual([
      'interrupted',
      'completed',
    ]);
  });

  it('has no workspace folders in a state saved before they existed', async () => {
    const store = await openStore(
      fileSystemWith({ workspaces: [{ sessions: [] }] }),
      '/user-data',
      '/home',
    );
    expect(store.state.workspaceFolders).toEqual([]);
    expect(store.state.workspaces[0].folderId).toBeNull();
  });

  it('turns a saved minute interval into an every-day schedule', async () => {
    const store = await openStore(
      fileSystemWith({ automations: [{ id: 'au1', intervalMinutes: 15 }] }),
      '/user-data',
      '/home',
    );
    expect(store.state.automations[0]).toEqual({
      id: 'au1',
      schedule: {
        kind: 'interval',
        minutes: 15,
        days: [0, 1, 2, 3, 4, 5, 6],
        window: null,
      },
    });
  });

  it('has not seen any version yet on a fresh install', async () => {
    const store = await openStore(fileSystemWith({}), '/user-data', '/home');
    expect(store.state.settings.lastSeenVersion).toBeNull();
  });

  it('stops pinning codex to the old default model placeholder', async () => {
    const store = await openStore(
      fileSystemWith({
        settings: { defaultModels: { claude: 'opus', codex: 'default' } },
        workspaces: [{ sessions: [{ agent: 'codex', model: 'default' }] }],
      }),
      '/user-data',
      '/home',
    );
    expect(store.state.settings.defaultModels.codex).toBe('');
    expect(store.state.workspaces[0].sessions[0].model).toBe('');
  });

  it('replaces saved settings that are not allowed with their defaults', async () => {
    const store = await openStore(
      fileSystemWith({
        settings: {
          theme: 'purple',
          reReviews: 'maybe',
          remotePort: 80,
          notifications: 'yes',
          loadout: 'claude:opus',
          autoTeam: { addAgents: 'ask', agents: 4, cost: 0, builder: null },
        },
      }),
      '/user-data',
      '/home',
    );
    expect(store.state.settings).toMatchObject({
      autoTeam: { cost: null },
      theme: 'system',
      reReviews: 'off',
      remotePort: 7420,
      notifications: true,
      loadout: [],
    });
  });

  it('keeps saved settings that are allowed', async () => {
    const autoTeam = {
      addAgents: 'always-ask',
      agents: 2,
      cost: 5,
      builder: { agent: 'codex', model: 'gpt-5', effort: 'high' },
    };
    const store = await openStore(
      fileSystemWith({
        settings: {
          theme: 'dark',
          reReviews: 'approve',
          remotePort: 8000,
          notifications: false,
          reviewModel: { agent: 'codex', model: 'gpt-5', effort: 'high' },
          autoTeam,
        },
      }),
      '/user-data',
      '/home',
    );
    expect(store.state.settings).toMatchObject({
      theme: 'dark',
      reReviews: 'approve',
      remotePort: 8000,
      notifications: false,
      reviewModel: { agent: 'codex', model: 'gpt-5', effort: 'high' },
      autoTeam,
    });
  });

  it('saves the state when two flushes overlap', async () => {
    const userData = await mkdtemp(path.join(tmpdir(), 'korev-store-'));
    try {
      const store = await openStore(nodeFileSystem, userData, '/home');

      await Promise.all([store.flush(), store.flush()]);

      const saved = await readFile(
        path.join(userData, 'korev-state.json'),
        'utf8',
      );
      expect(JSON.parse(saved).workspaces).toEqual([]);
    } finally {
      await rm(userData, { recursive: true, force: true });
    }
  });
});
