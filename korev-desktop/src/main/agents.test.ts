import { describe, expect, it } from 'vitest';
import {
  CLAUDE_MODELS,
  type AgentAvailability,
  type AgentKind,
} from '../shared/model';
import {
  AGENTS,
  detectAgents,
  reconcileDefaultModels,
  type TurnRequest,
} from './agents';
import {
  CommandNotFoundError,
  type CommandResult,
  type CommandRunner,
} from './command-runner';

const REQUEST: TurnRequest = {
  model: 'model',
  planMode: false,
  readOnly: false,
  writeLocked: false,
  noShell: false,
  noQuestions: false,
  effort: 'high',
  fast: false,
  toolApprovals: false,
  codexAutoReview: true,
  korevCli: false,
  resumeId: 'chat-1',
  fork: true,
  newSessionId: 'chat-2',
  systemPrompt: '',
  addDirs: [],
};

describe('forking a chat', () => {
  it.each<[AgentKind, string[]]>([
    ['claude', ['--resume', 'chat-1', '--fork-session']],
    ['codex', ['exec', 'fork']],
    ['opencode', ['--session', 'chat-1', '--fork']],
  ])('%s continues a copy of the conversation', (agent, expected) => {
    const args = AGENTS[agent].args(REQUEST).join(' ');

    expect(args).toContain(expected.join(' '));
    expect(args).toContain('chat-1');
  });
});

describe('korev CLI', () => {
  it('lets Claude run korev commands without asking', () => {
    const args = AGENTS.claude.args({ ...REQUEST, korevCli: true }).join(' ');

    expect(args).toContain('--allowedTools Bash(korev:*)');
  });
});

describe('codex sandbox', () => {
  it.each([
    { resumeId: null, fork: false },
    { resumeId: 'chat-1', fork: false },
    { resumeId: 'chat-1', fork: true },
  ])('routes eligible workspace requests to auto-review (%o)', (session) => {
    const args = AGENTS.codex.args({ ...REQUEST, ...session });

    expect(args).toContain('approvals_reviewer="auto_review"');
    expect(args).toContain('sandbox_mode="workspace-write"');
  });

  it.each([
    { planMode: true },
    { readOnly: true },
    { toolApprovals: true },
    { codexAutoReview: false },
  ])('does not opt into auto-review for %o', (mode) => {
    expect(AGENTS.codex.args({ ...REQUEST, ...mode })).not.toContain(
      'approvals_reviewer="auto_review"',
    );
  });

  it('lets workspace chats reach the network', () => {
    expect(AGENTS.codex.args(REQUEST)).toContain(
      'sandbox_workspace_write.network_access=true',
    );
  });

  it.each([null, 'chat-1'])(
    'lets workspace chats write the extra dirs (resume: %s)',
    (resumeId) => {
      const args = AGENTS.codex.args({
        ...REQUEST,
        resumeId,
        addDirs: ['/repo/.git', '/attachments'],
      });

      expect(args).toContain(
        'sandbox_workspace_write.writable_roots=["/repo/.git","/attachments"]',
      );
    },
  );

  it('keeps a chat without a shell out of Bash, read-only out of edits, and unattended out of questions', () => {
    const args = AGENTS.claude.args({
      ...REQUEST,
      readOnly: true,
      noShell: true,
      noQuestions: true,
    });

    expect(args.join(' ')).toContain(
      '--disallowedTools Edit Write NotebookEdit Bash AskUserQuestion',
    );
  });

  it.each([
    { planMode: true, readOnly: false },
    { planMode: false, readOnly: true },
  ])('lets read-only chats reach the network (%o)', (mode) => {
    const args = AGENTS.codex.args({ ...REQUEST, ...mode });

    expect(args).toContain('sandbox_mode="read-only"');
    expect(args).toContain('permissions.korev-read-only.network.enabled=true');
  });
});

type Responses = Record<string, Partial<CommandResult>>;

function runnerWith(responses: Responses): CommandRunner {
  return async (file, args) => {
    const response = responses[`${file} ${args.join(' ')}`];
    if (!response) throw new CommandNotFoundError(file);
    return { exitCode: 0, stdout: '', stderr: '', ...response };
  };
}

const CLAUDE_INSTALLED = {
  'claude --version': { stdout: '2.1.0 (Claude Code)' },
};
const CLAUDE_SIGNED_IN = {
  ...CLAUDE_INSTALLED,
  'claude auth status': {
    stdout: JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      email: 'ada@example.com',
      orgName: 'Ada Org',
    }),
  },
};
const CODEX_SIGNED_IN = {
  'codex --version': { stdout: 'codex-cli 0.50.0' },
  'codex login status': { stderr: 'Logged in using ChatGPT' },
  'codex debug models': {
    stdout: JSON.stringify({
      models: [
        {
          slug: 'gpt-mini',
          display_name: 'GPT Mini',
          priority: 2,
          visibility: 'list',
        },
        {
          slug: 'gpt-max',
          display_name: 'GPT Max',
          priority: 1,
          visibility: 'list',
          supported_reasoning_levels: [
            { effort: 'low', description: 'Fast' },
            { effort: 'ultra', description: 'Deepest' },
          ],
        },
      ],
    }),
  },
};

const OPENCODE_INSTALLED = {
  'opencode --version': { stdout: '2.4.0' },
  'opencode auth list --format json': { stdout: '[]' },
  'opencode models': {
    stdout: 'opencode/big-pickle\nanthropic/claude-sonnet-5-5\n',
  },
};

function detected(agents: AgentAvailability[], agent: AgentKind) {
  return agents.find((entry) => entry.agent === agent);
}

describe('detectAgents', () => {
  it('lists no models for an agent that is not installed', async () => {
    const agents = await detectAgents(runnerWith(CLAUDE_SIGNED_IN), {});

    expect(detected(agents, 'codex')).toMatchObject({
      version: null,
      account: null,
      models: [],
    });
  });

  it('lists no models for an agent that is not signed in', async () => {
    const agents = await detectAgents(
      runnerWith({
        ...CLAUDE_INSTALLED,
        'claude auth status': {
          exitCode: 1,
          stdout: JSON.stringify({ loggedIn: false }),
        },
      }),
      {},
    );

    expect(detected(agents, 'claude')).toMatchObject({
      version: '2.1.0',
      account: null,
      models: [],
    });
  });

  it('reads the account and models of signed-in agents', async () => {
    const agents = await detectAgents(
      runnerWith({ ...CLAUDE_SIGNED_IN, ...CODEX_SIGNED_IN }),
      {},
    );

    expect(detected(agents, 'claude')).toMatchObject({
      account: {
        method: 'claude.ai',
        email: 'ada@example.com',
        organization: 'Ada Org',
      },
      models: CLAUDE_MODELS,
    });
    expect(detected(agents, 'codex')).toMatchObject({
      account: { method: 'ChatGPT', email: null, organization: null },
      models: [
        { id: 'gpt-max', label: 'GPT Max', efforts: ['low', 'ultra'] },
        { id: 'gpt-mini', label: 'GPT Mini' },
      ],
    });
  });
});

describe('detecting Claude models', () => {
  const INITIALIZE =
    'claude -p --input-format stream-json --output-format stream-json --verbose';
  const EFFORTS = ['low', 'high'];

  it('lists the models Claude Code offers to the account', async () => {
    const reply = {
      type: 'control_response',
      response: {
        subtype: 'success',
        request_id: 'models',
        response: {
          models: [
            {
              value: 'default',
              resolvedModel: 'claude-opus-5-5',
              displayName: 'Default (recommended)',
            },
            {
              value: 'opus',
              resolvedModel: 'claude-opus-5-5',
              displayName: 'Opus 5.5',
              supportedEffortLevels: EFFORTS,
            },
            {
              value: 'claude-mythos-1',
              resolvedModel: 'claude-mythos-1',
              displayName: 'Mythos 1',
            },
          ],
        },
      },
    };
    const agents = await detectAgents(
      runnerWith({
        ...CLAUDE_SIGNED_IN,
        [INITIALIZE]: {
          stdout: `{"type":"system","subtype":"hook_started"}\n${JSON.stringify(reply)}\n`,
        },
      }),
      {},
    );

    expect(detected(agents, 'claude')?.models).toEqual([
      { id: 'claude-opus-5-5', label: 'Opus 5.5', efforts: EFFORTS },
      { id: 'claude-mythos-1', label: 'Mythos 1' },
    ]);
  });

  it('falls back to the known models when Claude Code sends no list', async () => {
    const agents = await detectAgents(
      runnerWith({ ...CLAUDE_SIGNED_IN, [INITIALIZE]: { stdout: 'oops' } }),
      {},
    );

    expect(detected(agents, 'claude')?.models).toEqual(CLAUDE_MODELS);
  });
});

describe('detecting opencode', () => {
  it('is ready without a login, because its free models need none', async () => {
    const agents = await detectAgents(runnerWith(OPENCODE_INSTALLED), {});

    expect(detected(agents, 'opencode')).toMatchObject({
      version: '2.4.0',
      account: { method: null },
      models: [
        { id: 'opencode/big-pickle', label: 'opencode/big-pickle' },
        {
          id: 'anthropic/claude-sonnet-5-5',
          label: 'anthropic/claude-sonnet-5-5',
        },
      ],
    });
  });
});

describe('detecting antigravity', () => {
  it('is ready once agy can list models', async () => {
    const agents = await detectAgents(
      runnerWith({
        'agy --version': { stdout: 'agy 1.6.0' },
        'agy models': { stdout: 'gemini-3-pro  Gemini 3 Pro\n' },
      }),
      {},
    );

    expect(detected(agents, 'antigravity')).toMatchObject({
      version: '1.6.0',
      account: { method: null },
      models: [{ id: 'gemini-3-pro', label: 'Gemini 3 Pro' }],
    });
  });

  it('is signed out when agy cannot list models', async () => {
    const agents = await detectAgents(
      runnerWith({
        'agy --version': { stdout: 'agy 1.6.0' },
        'agy models': { exitCode: 1, stdout: '' },
      }),
      {},
    );

    expect(detected(agents, 'antigravity')).toMatchObject({
      version: '1.6.0',
      account: null,
    });
  });
});

describe('reconcileDefaultModels', () => {
  const READY: AgentAvailability[] = [
    {
      agent: 'claude',
      version: '2.1.0',
      account: { method: 'claude.ai', email: null, organization: null },
      models: CLAUDE_MODELS,
    },
    {
      agent: 'codex',
      version: '0.50.0',
      account: { method: 'ChatGPT', email: null, organization: null },
      models: [
        { id: 'gpt-max', label: 'GPT Max' },
        { id: 'gpt-mini', label: 'GPT Mini' },
      ],
    },
  ];

  it('picks the first model when the saved one is not offered', () => {
    expect(
      reconcileDefaultModels(
        {
          claude: CLAUDE_MODELS[1].id,
          codex: '',
          opencode: '',
          antigravity: '',
        },
        READY,
      ),
    ).toEqual({
      claude: CLAUDE_MODELS[1].id,
      codex: 'gpt-max',
      opencode: '',
      antigravity: '',
    });
  });

  it('leaves agents that are not ready alone', () => {
    const notReady = READY.map((entry) => ({
      ...entry,
      account: null,
      models: [],
    }));

    expect(
      reconcileDefaultModels(
        { claude: 'gone', codex: '', opencode: '', antigravity: '' },
        notReady,
      ),
    ).toEqual({ claude: 'gone', codex: '', opencode: '', antigravity: '' });
  });
});

describe('opencode args', () => {
  const NEW_CHAT = { ...REQUEST, resumeId: null, fork: false };

  it.each<[string, Partial<TurnRequest>, string]>([
    ['writes', {}, 'run --format json --thinking --auto --model model'],
    ['plans', { planMode: true }, '--auto --agent plan --model model'],
    [
      'stays read-only',
      { readOnly: true },
      '--auto --agent plan --model model',
    ],
    ['uses its own default model', { model: '' }, '--thinking --auto'],
  ])('%s', (_, change, expected) => {
    const args = AGENTS.opencode.args({ ...NEW_CHAT, ...change }).join(' ');

    expect(args.endsWith(expected)).toBe(true);
  });
});

describe('codex model flag', () => {
  it('lets codex use its own default when no model is chosen', () => {
    expect(AGENTS.codex.args({ ...REQUEST, model: '' })).not.toContain(
      '--model',
    );
  });
});
