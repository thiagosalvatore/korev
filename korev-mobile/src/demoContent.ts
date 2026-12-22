import { parseUnifiedDiff } from '../../korev-desktop/src/shared/diff';
import {
  DEFAULT_BRIEFING_FOCUS,
  SYSTEM_BRIEFING_LANGUAGE,
} from '../../korev-desktop/src/shared/explainer';
import {
  CLAUDE_MODELS,
  DEFAULT_EFFORT,
  EMPTY_SCRIPTS,
  type AgentKind,
  type AppState,
  type AskChat,
  type Automation,
  type ChatItem,
  type CheckState,
  type FileChange,
  type FileContents,
  type ChatSession,
  type InboxPullRequest,
  type OrchestrationRun,
  type PrStatus,
  type PrThread,
  type Repo,
  type Settings,
  type Workspace,
  type WorkspaceRuntime,
} from '../../korev-desktop/src/shared/model';
import { DEFAULT_AUTO_TEAM } from '../../korev-desktop/src/shared/teams';

export const NEW_CHAT_TITLE = 'New chat';
export const DEMO_BASE_BRANCH = 'main';
export const DEMO_BRANCHES = [
  DEMO_BASE_BRANCH,
  'develop',
  'release/2026.12',
  'release/2026.11',
];
const DEMO_HOME = '/Users/you';
const DEMO_PORT = 3000;
const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

export const DEMO_REPLY =
  'This is the Korev demo, so no agent is running. With your Mac paired, the agent would now work on this in its own worktree, and you would watch every step here as it happens.';

export const DEMO_CHANGES: FileChange[] = [
  {
    path: 'src/search/query.ts',
    status: 'M',
    additions: 6,
    deletions: 3,
  },
  {
    path: 'db/migrations/add_trigram_index.sql',
    status: 'A',
    additions: 6,
    deletions: 0,
  },
];

export const DEMO_DIFFS: Record<string, string> = {
  'src/search/query.ts': [
    '@@ -12,8 +12,13 @@ export async function searchAccounts(term: string) {',
    '   const db = await connect();',
    '   const rows = await db.query(',
    "-    'SELECT * FROM accounts WHERE name ILIKE $1',",
    '-    [`%${term}%`],',
    "+    'SELECT * FROM accounts WHERE name % $1 OR email % $1',",
    '+    [term],',
    '   );',
    '-  return rows;',
    '+  if (!rows.length) {',
    '+    return [];',
    '+  }',
    '+  return rows.slice(0, MAX_RESULTS);',
    ' }',
  ].join('\n'),
  'db/migrations/add_trigram_index.sql': [
    '@@ -0,0 +1,6 @@',
    '+CREATE EXTENSION IF NOT EXISTS pg_trgm;',
    '+',
    '+CREATE INDEX accounts_name_trgm',
    '+  ON accounts USING gin (name gin_trgm_ops);',
    '+CREATE INDEX accounts_email_trgm',
    '+  ON accounts USING gin (email gin_trgm_ops);',
  ].join('\n'),
};

export const DEMO_CHANGES_REVIEW_REPLY =
  'This is the Korev demo, so no agent is running. With your Mac paired, the agent would now read the changes in this workspace and list what to fix, most severe first.';

export function demoFile(path: string): FileContents {
  const patch = DEMO_DIFFS[path];
  if (!patch) return { kind: 'missing' };
  const lines = parseUnifiedDiff(patch)
    .filter((row) => row.type !== 'del' && row.type !== 'hunk')
    .map((row) => row.code);
  return { kind: 'text', text: lines.join('\n') };
}

export const DEMO_SETUP_OUTPUT =
  '$ npm ci\r\n\u001b[32madded 412 packages\u001b[0m in 9s\r\n';

export const DEMO_RUN_OUTPUT =
  '$ npm run dev\r\n\r\n> acme-web@1.0.0 dev\r\n> vite\r\n\r\n  \u001b[32mVITE\u001b[0m ready in 412 ms\r\n\r\n  ➜  Local: http://localhost:3000/\r\n';

export const DEMO_THREADS: PrThread[] = [
  {
    id: 'demo-thread-email',
    path: 'src/search/query.ts',
    line: 15,
    diffHunk:
      "@@ -12,8 +12,13 @@\n   const rows = await db.query(\n-    'SELECT * FROM accounts WHERE name ILIKE $1',\n+    'SELECT * FROM accounts WHERE name % $1 OR email % $1',",
    isResolved: false,
    isOutdated: false,
    comments: [
      {
        id: 'demo-comment-email',
        author: 'maria',
        isBot: false,
        body: 'Does `email % $1` use the new index too? I only see one on `name`.',
        url: 'https://github.com/acme/acme-web/pull/87',
        createdAt: '2026-11-22T09:00:00.000Z',
      },
    ],
  },
  {
    id: 'demo-thread-limit',
    path: 'src/search/query.ts',
    line: 22,
    diffHunk: '+  return rows.slice(0, MAX_RESULTS);',
    isResolved: true,
    isOutdated: false,
    comments: [
      {
        id: 'demo-comment-limit',
        author: 'maria',
        isBot: false,
        body: 'Limit this in SQL rather than in memory?',
        url: 'https://github.com/acme/acme-web/pull/87',
        createdAt: '2026-11-22T08:40:00.000Z',
      },
      {
        id: 'demo-comment-limit-reply',
        author: 'you',
        isBot: false,
        body: 'Done, it is a `LIMIT` now.',
        url: 'https://github.com/acme/acme-web/pull/87',
        createdAt: '2026-11-22T08:55:00.000Z',
      },
    ],
  },
];

const DEMO_CONTEXT = { usedTokens: 84_000, windowTokens: 200_000 };

export const DEMO_SLASH_COMMANDS = [
  'review',
  'security-review',
  'init',
  'compact',
];

export const DEMO_REVIEW_REPLY =
  'This is the Korev demo, so no agent is running. With your Mac paired, the agent would now read the pull request with gh and list what to fix, most severe first.';

const DEMO_LOGIN = 'you';

export const DEMO_DICTATION =
  'Add a loading state to the billing page while the card is saved.';

export const PLAN_REPLY =
  'Here is my plan. Approve it and I will start, or tell me what to change.';

export const PLAN = `## Plan

1. Add the setting to the settings schema, with **system** as the default.
2. Read the setting in the theme provider and follow the system theme when it is unset.
3. Add the picker to Settings → Appearance.
4. Add a test for each of the three choices.`;

export const PLAN_APPROVED_REPLY =
  'Working on the plan now. In the demo nothing is changed; with your Mac paired, the agent edits the code in this workspace.';

export const RUN_RESUMED_REPLY =
  'Thanks. The run continues where it paused: t3 starts once the webhook retries are done.';
export const DEMO_AUTOMATION_REPLY =
  'This is the Korev demo, so no agent is running. With your Mac paired, the agent would now check your tools for work and Korev would open a workspace for each piece it finds.';

export const DENIED_REPLY = 'OK. I will not do that. What should I do instead?';

export const DEMO_FILES = [
  'README.md',
  'package.json',
  'src/app.tsx',
  'src/auth/login.ts',
  'src/auth/session.ts',
  'src/billing/BillingPage.tsx',
  'src/checkout/cart.ts',
  'src/settings/theme.ts',
  'tests/login.test.ts',
];
export const DEMO_ARTIFACTS = ['.context/plans/login-redirect.md'];

export function answerReply(choice: string): string {
  return `Going with ${choice}. I am adding the checkout endpoint, the link to the customer portal and a webhook that keeps each customer's plan in sync.`;
}

export function createPrReply(branch: string, number: number): string {
  return `Pushed ${branch} and opened pull request #${number} against ${DEMO_BASE_BRANCH}.`;
}

const WEB: Repo = {
  id: 'demo-repo-web',
  name: 'acme-web',
  path: `${DEMO_HOME}/code/acme-web`,
  defaultBranch: DEMO_BASE_BRANCH,
  scripts: {
    ...EMPTY_SCRIPTS,
    setup: 'npm ci',
    run: [{ name: 'dev', command: 'npm run dev' }],
  },
};

const API: Repo = {
  id: 'demo-repo-api',
  name: 'acme-api',
  path: `${DEMO_HOME}/code/acme-api`,
  defaultBranch: DEMO_BASE_BRANCH,
  scripts: EMPTY_SCRIPTS,
};

const SETTINGS: Settings = {
  theme: 'system',
  darkTheme: 'korev',
  lightTheme: 'korev',
  accentColor: '',
  defaultAgent: 'claude',
  defaultModels: {
    claude: CLAUDE_MODELS[0].id,
    codex: '',
    opencode: '',
    antigravity: '',
  },
  claudeAccounts: [],
  claudeAccount: null,
  branchPrefix: '',
  workspacesRoot: `${DEMO_HOME}/korev/workspaces`,
  defaultEffort: DEFAULT_EFFORT,
  defaultPlanMode: false,
  defaultTeam: null,
  autoTeam: DEFAULT_AUTO_TEAM,
  reviewModel: null,
  explainModel: null,
  briefingFocus: DEFAULT_BRIEFING_FOCUS,
  briefingLanguage: SYSTEM_BRIEFING_LANGUAGE,
  autoRenameBranches: true,
  queueWhileRunning: true,
  chatActivity: 'collapsed',
  deleteBranchOnArchive: false,
  archiveOnMerge: false,
  archiveReviews: false,
  explainReviews: false,
  reReviews: 'off',
  keepPrsReady: false,
  maxUnattended: 3,
  createPrWith: 'korev',
  prCheckSeconds: 30,
  reviewReplies: 'reply',
  reviewReplyInstructions: '',
  toolApprovals: false,
  askFollowsToolApprovals: false,
  codexAutoReview: true,
  orchestration: true,
  loadout: [],
  snippets: [],
  editor: 'cursor',
  notifications: true,
  notificationSound: true,
  notificationSoundFile: '',
  keepAwake: true,
  keepRunningInBackground: true,
  signAgentCommits: false,
  remoteAccess: true,
  remotePort: 0,
  phoneNotificationsUrl: '',
  dictationLanguage: 'auto',
  windowBounds: null,
  lastSeenVersion: null,
};

export function demoSession(
  id: string,
  title: string,
  createdAt: string,
  agent: AgentKind = 'claude',
): ChatSession {
  return {
    id,
    title,
    agent,
    model: SETTINGS.defaultModels[agent],
    effort: DEFAULT_EFFORT[agent],
    fast: false,
    planMode: false,
    agentSessionId: null,
    forkOnNextTurn: false,
    createdAt,
  };
}

export function demoWorkspace(
  id: string,
  repo: Pick<Repo, 'id' | 'name'>,
  branch: string,
  name: string,
  session: ChatSession,
): Workspace {
  return {
    id,
    repoId: repo.id,
    groupId: null,
    name,
    branch,
    baseBranch: DEMO_BASE_BRANCH,
    path: `${SETTINGS.workspacesRoot}/${repo.name}/${branch}`,
    port: DEMO_PORT,
    createdAt: session.createdAt,
    archivedAt: null,
    restoredAt: null,
    archiveSnapshot: null,
    label: null,
    keepAfterMerge: false,
    pausePrReady: false,
    keepPrReady: false,
    prReadyHandled: [],
    prProblemsDismissed: [],
    untrackedPrs: [],
    awaitsLane: false,
    sessions: [session],
    prs: [],
  };
}

export function demoRuntime(
  patch: Partial<WorkspaceRuntime> = {},
): WorkspaceRuntime {
  return {
    status: 'idle',
    unread: false,
    stats: null,
    prs: [],
    strayWorktrees: [],
    message: null,
    setupError: null,
    pendingPrompt: null,
    runUrl: null,
    ...patch,
  };
}

export function demoRepoUrl(repo: Pick<Repo, 'name'>): string {
  return `https://github.com/acme/${repo.name}`;
}

export function demoPullRequest(
  repo: Pick<Repo, 'name'>,
  number: number,
  title: string,
  branch: string,
  createdAt: string,
  patch: Partial<PrStatus> = {},
): PrStatus {
  return {
    number,
    url: `${demoRepoUrl(repo)}/pull/${number}`,
    title,
    state: 'OPEN',
    isDraft: false,
    mergeable: 'MERGEABLE',
    reviewDecision: 'APPROVED',
    mergedAt: null,
    headRefName: branch,
    headRefOid: `${number}`.padStart(7, '0'),
    baseRefName: DEMO_BASE_BRANCH,
    createdAt,
    checks: demoChecks({
      test: 'success',
      lint: 'success',
      typecheck: 'success',
    }),
    stack: null,
    unansweredThreads: [],
    prSteward: false,
    ...patch,
  };
}

function demoChecks(states: Record<string, CheckState>): PrStatus['checks'] {
  return Object.entries(states).map(([name, state]) => ({
    name,
    state,
    url: null,
    required: true,
  }));
}

function withTrackedPr(workspace: Workspace, pr: PrStatus): Workspace {
  return {
    ...workspace,
    prs: [{ url: pr.url, sessionId: workspace.sessions[0].id }],
  };
}

function conversation(
  idPrefix: string,
  task: string,
  at: string,
  reply: string,
  minutes: number,
): ChatItem[] {
  return [
    user(`${idPrefix}-1`, task, at),
    { id: `${idPrefix}-2`, kind: 'assistant', text: reply },
    finished(`${idPrefix}-3`, minutes),
  ];
}

function user(id: string, text: string, at: string): ChatItem {
  return { id, kind: 'user', text, at, checkpoint: null };
}

function finished(id: string, minutes: number, changed = false): ChatItem {
  return {
    id,
    kind: 'result',
    ok: true,
    text: '',
    durationMs: minutes * MINUTE_MS,
    costUsd: null,
    context: DEMO_CONTEXT,
    turn: changed
      ? {
          range: { from: `${id}-before`, to: `${id}-after` },
          files: DEMO_CHANGES,
        }
      : null,
  };
}

function tool(
  id: string,
  name: string,
  summary: string,
  output: string | null = '',
): ChatItem {
  return {
    id,
    kind: 'tool',
    name,
    summary,
    detail: '',
    output,
    failed: false,
  };
}

function inboxEntry(
  repo: Repo,
  pr: PrStatus,
  reason: InboxPullRequest['reason'],
  author: string,
  checks: InboxPullRequest['checks'],
): InboxPullRequest {
  return {
    repoId: repo.id,
    reason,
    number: pr.number,
    title: pr.title,
    url: pr.url,
    author,
    isDraft: pr.isDraft,
    headRefName: pr.headRefName,
    baseRefName: pr.baseRefName,
    createdAt: pr.createdAt,
    updatedAt: pr.createdAt,
    reviewDecision: pr.reviewDecision,
    mergeable: pr.mergeable,
    checks,
    unresolvedThreads: 0,
    hasApproval: pr.reviewDecision === 'APPROVED',
    requestedAsCodeOwner: false,
  };
}

export interface DemoWorld {
  state: AppState;
  inbox: InboxPullRequest[];
  transcripts: Map<string, ChatItem[]>;
  replies: { sessionId: string; text: string }[];
}

export function demoWorld(now: number): DemoWorld {
  const ago = (minutes: number) =>
    new Date(now - minutes * MINUTE_MS).toISOString();

  const login = demoWorkspace(
    'demo-ws-login',
    WEB,
    'fix-login-redirect',
    'Fix login redirect',
    demoSession('demo-session-login', 'Fix login redirect', ago(200)),
  );
  const billing = demoWorkspace(
    'demo-ws-billing',
    WEB,
    'add-billing-page',
    'Add billing page',
    demoSession('demo-session-billing', 'Add billing page', ago(150)),
  );
  const searchPr = demoPullRequest(
    API,
    87,
    'Speed up search with a trigram index',
    'speed-up-search',
    ago(50),
  );
  const search = withTrackedPr(
    demoWorkspace(
      'demo-ws-search',
      API,
      'speed-up-search',
      'Speed up search',
      demoSession('demo-session-search', 'Speed up search', ago(70)),
    ),
    searchPr,
  );
  const onboardingPr = demoPullRequest(
    WEB,
    79,
    'Rewrite the onboarding copy',
    'onboarding-copy',
    ago(95),
    { state: 'MERGED', mergedAt: ago(30) },
  );
  const onboarding = withTrackedPr(
    demoWorkspace(
      'demo-ws-onboarding',
      WEB,
      'onboarding-copy',
      'Onboarding copy',
      demoSession('demo-session-onboarding', 'Onboarding copy', ago(100)),
    ),
    onboardingPr,
  );
  const webhooksPr = demoPullRequest(
    API,
    91,
    'Retry failed webhooks with backoff',
    'webhook-retries',
    ago(12),
    {
      reviewDecision: null,
      checks: demoChecks({ test: 'pending', lint: 'success' }),
    },
  );
  const webhooks = withTrackedPr(
    demoWorkspace(
      'demo-ws-webhooks',
      API,
      'webhook-retries',
      'Webhook retries',
      demoSession('demo-session-webhooks', 'Webhook retries', ago(90)),
    ),
    webhooksPr,
  );
  const checkoutPr = demoPullRequest(
    API,
    90,
    'Fix the flaky checkout test',
    'fix-flaky-checkout',
    ago(20),
    {
      reviewDecision: null,
      checks: demoChecks({ e2e: 'failure', test: 'success', lint: 'success' }),
    },
  );
  const webhookRetryPr = demoPullRequest(
    API,
    91,
    'Retry failed checkout webhooks',
    'retry-checkout-webhooks',
    ago(15),
    { reviewDecision: null },
  );
  const checkoutWorkspace = withTrackedPr(
    demoWorkspace(
      'demo-ws-checkout',
      API,
      'fix-flaky-checkout',
      'Fix flaky checkout',
      demoSession('demo-session-checkout', 'Fix flaky checkout', ago(40)),
    ),
    checkoutPr,
  );
  const checkout: Workspace = {
    ...checkoutWorkspace,
    prs: [
      ...checkoutWorkspace.prs,
      { url: webhookRetryPr.url, sessionId: checkoutWorkspace.sessions[0].id },
    ],
  };
  const sessionRefresh = (repo: Repo, awaitsLane: boolean): Workspace => ({
    ...demoWorkspace(
      `demo-ws-session-refresh-${repo.id}`,
      repo,
      'session-refresh',
      'Session refresh',
      demoSession(
        `demo-session-refresh-${repo.id}`,
        'Session refresh',
        ago(60),
      ),
    ),
    groupId: 'demo-group-session-refresh',
    awaitsLane,
  });
  const sessionRefreshWeb = sessionRefresh(WEB, false);
  const sessionRefreshApi = sessionRefresh(API, true);
  const designFolder = {
    id: 'demo-folder-design',
    repoId: WEB.id,
    name: 'Design',
  };
  const darkMode: Workspace = {
    ...demoWorkspace(
      'demo-ws-dark',
      WEB,
      'dark-mode-settings',
      'Dark mode settings',
      demoSession('demo-session-dark', 'Dark mode settings', ago(120)),
    ),
    folderId: designFolder.id,
  };
  const payments = demoWorkspace(
    'demo-ws-payments',
    API,
    'reliable-payments',
    'Reliable payments',
    demoSession('demo-session-payments', 'Reliable payments', ago(110)),
  );
  const paymentsRun: OrchestrationRun = {
    id: 'demo-run-payments',
    coordinatorSessionId: payments.sessions[0].id,
    coordinatorWorkspaceId: payments.id,
    objective: 'Make checkout and webhooks reliable',
    depth: 0,
    parentRunId: null,
    tasks: [
      {
        id: 't1',
        title: 'Fix the flaky checkout test',
        spec: '',
        deps: [],
        repoId: API.id,
        status: 'completed',
        workspaceId: checkout.id,
        sessionId: checkout.sessions[0].id,
        result: {
          outcome: 'succeeded',
          summary:
            'The test clicked Pay before the card form loaded. It now waits for the form. Opened #90.',
          files: ['e2e/checkout.spec.ts'],
        },
      },
      {
        id: 't2',
        title: 'Retry failed webhooks with backoff',
        spec: '',
        deps: [],
        repoId: API.id,
        status: 'interrupted',
        workspaceId: webhooks.id,
        sessionId: webhooks.sessions[0].id,
        result: null,
      },
      {
        id: 't3',
        title: 'Document the retry policy',
        spec: '',
        deps: ['t1', 't2'],
        repoId: API.id,
        status: 'pending',
        workspaceId: null,
        sessionId: null,
        result: null,
      },
    ],
    questions: [],
    gates: [],
    wakes: 100,
    paused: true,
    heldMessages: [],
    createdAt: ago(45),
  };
  const pricing: Workspace = {
    ...demoWorkspace(
      'demo-ws-pricing',
      WEB,
      'pricing-page-copy',
      'Pricing page copy',
      demoSession(
        'demo-session-pricing',
        'Pricing page copy',
        ago(3 * DAY_MINUTES),
      ),
    ),
    archivedAt: ago(2 * DAY_MINUTES),
  };
  const ask: AskChat = {
    id: 'demo-ask-sessions',
    repoIds: [WEB.id, API.id],
    session: demoSession(
      'demo-session-ask',
      'How are sessions refreshed?',
      ago(180),
    ),
    createdAt: ago(180),
    lastMessageAt: ago(178),
    unread: true,
  };
  const tickets: Automation = {
    id: 'demo-automation-tickets',
    name: 'Support tickets',
    prompt:
      'Read my open support tickets. For each one assigned to me that is not in progress and needs a code change, open a workspace to fix it.',
    schedule: {
      kind: 'interval',
      minutes: 10,
      days: [1, 2, 3, 4, 5],
      window: { from: '09:00', until: '18:00' },
    },
    repoIds: [WEB.id, API.id],
    enabled: true,
    createdAt: ago(3 * 24 * 60),
    lastRunAt: ago(8),
    usedKeys: ['SUP-1432', 'SUP-1437'],
  };
  const ticketRun = (
    id: string,
    minutes: number,
    workspaceIds: string[],
    notes: string[],
  ): AskChat => ({
    id,
    repoIds: [],
    session: demoSession(`${id}-session`, tickets.name, ago(minutes)),
    createdAt: ago(minutes),
    lastMessageAt: ago(minutes - 1),
    automationRun: { automationId: tickets.id, workspaceIds, notes },
  });
  const ticketRuns = [
    ticketRun('demo-ask-tickets-1', 18, [billing.id], []),
    ticketRun(
      'demo-ask-tickets-2',
      8,
      [],
      ['Skipped SUP-1432: pull request #79 is merged.'],
    ),
  ];

  const state: AppState = {
    repos: [WEB, API],
    folders: [],
    workspaceFolders: [designFolder],
    rootOrder: [WEB.id, API.id],
    workspaces: [
      login,
      billing,
      onboarding,
      webhooks,
      search,
      checkout,
      sessionRefreshWeb,
      sessionRefreshApi,
      payments,
      pricing,
      darkMode,
    ],
    askChats: [ask, ...ticketRuns],
    runs: [paymentsRun],
    automations: [tickets],
    unattendedQueue: [],
    settings: SETTINGS,
    runtime: {
      [login.id]: demoRuntime({ status: 'working' }),
      [billing.id]: demoRuntime({ status: 'waiting', unread: true }),
      [search.id]: demoRuntime({
        stats: { additions: 128, deletions: 14 },
        prs: [searchPr],
      }),
      [onboarding.id]: demoRuntime({
        stats: { additions: 64, deletions: 41 },
        prs: [onboardingPr],
      }),
      [webhooks.id]: demoRuntime({
        stats: { additions: 96, deletions: 14 },
        prs: [webhooksPr],
      }),
      [checkout.id]: demoRuntime({
        stats: { additions: 23, deletions: 9 },
        prs: [checkoutPr, webhookRetryPr],
      }),
      [sessionRefreshWeb.id]: demoRuntime({
        stats: { additions: 42, deletions: 7 },
      }),
      [sessionRefreshApi.id]: demoRuntime(),
      [payments.id]: demoRuntime(),
      [darkMode.id]: demoRuntime({ stats: { additions: 210, deletions: 38 } }),
    },
    runningSessions: [login.sessions[0].id],
    waitingSessions: [billing.sessions[0].id],
    runningTerminals: [],
    planLimits: {},
    spotlights: {},
    agents: [
      {
        agent: 'claude',
        version: 'demo',
        account: { method: 'demo', email: null, organization: null },
        models: CLAUDE_MODELS,
      },
    ],
    claudeAccountModels: {},
    editors: [],
    remote: { address: null, devices: [], loginUrl: null, error: null },
    dictation: { status: 'ready' },
    update: null,
    whatsNew: null,
  };

  const transcripts = new Map<string, ChatItem[]>([
    [
      login.sessions[0].id,
      [
        user(
          'demo-login-1',
          'After signing in, people land on /home instead of the page they came from. Fix it.',
          ago(6),
        ),
        {
          id: 'demo-login-5',
          kind: 'assistant',
          text: 'I will find where the return URL is lost between the sign-in page and the callback.',
        },
        tool('demo-login-2', 'Grep', '"returnTo" in src/auth'),
        tool('demo-login-3', 'Read', 'src/auth/callback.ts'),
        tool('demo-login-6', 'Read', 'src/auth/state.ts'),
        {
          id: 'demo-login-7',
          kind: 'assistant',
          text: 'Found it. The sign-in state keeps only the CSRF token, so the callback has nowhere to send people back to.',
        },
        tool('demo-login-8', 'Edit', 'src/auth/state.ts', null),
        {
          id: 'demo-login-4',
          kind: 'todos',
          todos: [
            { text: 'Find where the return URL is lost', status: 'completed' },
            {
              text: 'Keep the return URL through the sign-in round trip',
              status: 'in_progress',
            },
            { text: 'Add a test', status: 'pending' },
          ],
        },
      ],
    ],
    [
      billing.sessions[0].id,
      [
        user(
          'demo-billing-1',
          'Add a billing page where customers can change their plan and update their card.',
          ago(3),
        ),
        {
          id: 'demo-billing-2',
          kind: 'assistant',
          text: 'The page and the plan picker are in place. Before I connect payments, I need one decision from you.',
        },
        {
          id: 'demo-billing-3',
          kind: 'permission',
          tool: 'AskUserQuestion',
          summary: 'Which payment provider should I use?',
          detail: '',
          plan: null,
          status: 'pending',
          questions: [
            {
              question: 'Which payment provider should I use?',
              header: 'Provider',
              multiSelect: false,
              options: [
                {
                  label: 'Stripe',
                  description:
                    'Stripe Checkout and the Stripe customer portal.',
                },
                {
                  label: 'Paddle',
                  description:
                    'Paddle is the merchant of record, so it handles sales tax.',
                },
              ],
            },
          ],
        },
      ],
    ],
    [
      search.sessions[0].id,
      [
        user(
          'demo-search-1',
          'Search takes two seconds on large accounts. Make it fast.',
          ago(70),
        ),
        tool('demo-search-2', 'Edit', 'db/migrations/add_trigram_index.sql'),
        tool('demo-search-3', 'Bash', 'npm run bench:search'),
        {
          id: 'demo-search-4',
          kind: 'assistant',
          text: 'Added a trigram index in `db/migrations/add_trigram_index.sql` and changed the query in `src/search/query.ts:14` to use it. On the benchmark, p95 went from 1.9 s to 120 ms. I opened #87.',
        },
        finished('demo-search-5', 4, true),
      ],
    ],
    [
      darkMode.sessions[0].id,
      [
        user(
          'demo-dark-1',
          'Add a theme setting to Settings → Appearance: system, light, dark.',
          ago(120),
        ),
        tool('demo-dark-2', 'Edit', 'src/settings/Appearance.tsx'),
        {
          id: 'demo-dark-3',
          kind: 'assistant',
          text: 'Done. The setting defaults to system, and the app follows the system theme until you pick one. Tests pass.',
        },
        finished('demo-dark-4', 3),
      ],
    ],
    [
      onboarding.sessions[0].id,
      conversation(
        'demo-onboarding',
        'Rewrite the onboarding copy so each step says what the person gets, not what they must do.',
        ago(100),
        'Rewrote the five onboarding steps. Each title now names the result, and the buttons use the same verbs as the steps. #79 is merged.',
        6,
      ),
    ],
    [
      webhooks.sessions[0].id,
      conversation(
        'demo-webhooks',
        'Retry failed webhook deliveries with exponential backoff, up to 5 times.',
        ago(90),
        'Failed deliveries now retry after 1, 2, 4, 8 and 16 minutes. After the fifth failure the delivery is marked as dead and shows in the dashboard. I opened #91.',
        9,
      ),
    ],
    [
      checkout.sessions[0].id,
      conversation(
        'demo-checkout',
        'The checkout e2e test fails about one run in five. Find out why and fix it.',
        ago(40),
        'The test clicked Pay before the card form finished loading. It now waits for the form to be ready. I opened #90, but e2e still fails on CI, so there is one more cause to find.',
        7,
      ),
    ],
    [
      payments.sessions[0].id,
      conversation(
        'demo-payments',
        'Make checkout and webhooks reliable: fix the flaky checkout test, retry failed webhooks, then document the retry policy.',
        ago(45),
        'I split this into three tasks and started a worker for t1 and t2. t3 starts when both are done.',
        2,
      ),
    ],
    [
      ticketRuns[0].session.id,
      conversation(
        'demo-tickets-1',
        tickets.prompt,
        ago(18),
        'SUP-1437 asks for a billing page and needs a code change, so I asked Korev to open a workspace in acme-web for it.',
        2,
      ),
    ],
    [
      ticketRuns[1].session.id,
      conversation(
        'demo-tickets-2',
        tickets.prompt,
        ago(8),
        'SUP-1432 is fixed by #79, which is merged, so there is nothing new to open.',
        1,
      ),
    ],
    [
      ask.session.id,
      [
        user('demo-ask-1', 'How are sessions refreshed?', ago(180)),
        {
          id: 'demo-ask-2',
          kind: 'assistant',
          text: 'acme-web keeps a short-lived access token in memory and a refresh token in an httpOnly cookie. When a request gets a 401, `apiClient` calls `POST /auth/refresh` on acme-api once, stores the new access token and retries the request.',
        },
        finished('demo-ask-3', 1),
      ],
    ],
  ]);

  const inbox = [
    inboxEntry(
      WEB,
      demoPullRequest(
        WEB,
        96,
        'Cache search results per query',
        'sam/search-cache',
        ago(25),
        { reviewDecision: 'REVIEW_REQUIRED' },
      ),
      'review-requested',
      'sam',
      'success',
    ),
    inboxEntry(
      API,
      demoPullRequest(
        API,
        93,
        'Rate limit the webhook sender',
        'priya/webhook-limits',
        ago(65),
        { reviewDecision: 'REVIEW_REQUIRED', mergeable: 'CONFLICTING' },
      ),
      'review-requested',
      'priya',
      'failure',
    ),
    inboxEntry(API, webhooksPr, 'authored', DEMO_LOGIN, 'pending'),
    inboxEntry(API, checkoutPr, 'authored', DEMO_LOGIN, 'failure'),
    inboxEntry(API, searchPr, 'authored', DEMO_LOGIN, 'success'),
  ];

  return {
    state,
    inbox,
    transcripts,
    replies: [
      {
        sessionId: login.sessions[0].id,
        text: 'The return URL was lost in callback.ts, because the sign-in state only kept the CSRF token. The state now carries the return path too, and the callback checks that the path is on our own site before it redirects. I added a test for both cases.',
      },
    ],
  };
}
