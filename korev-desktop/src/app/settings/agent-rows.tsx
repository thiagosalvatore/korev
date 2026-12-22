import { useState } from 'react';
import { Button, cn, Input, Select, Switch, Tabs } from '../../design-system';
import {
  accountModels,
  AGENT_KINDS,
  AGENT_LABELS,
  effortLevels,
  isAgentReady,
  type AgentAvailability,
  type AgentKind,
  type AppState,
} from '../../shared/model';
import { api } from '../bridge';
import { CLAUDE_LOGIN_LABEL } from '../chat/ClaudeAccountPicker';
import { reportFailure, toast } from '../ui/toast';
import { BlockRow, Row, update, useRowText } from './controls';

function agentEntry(state: AppState, agent: AgentKind) {
  return state.agents.find((entry) => entry.agent === agent);
}

type AgentStatus = 'checking' | 'missing' | 'signed-out' | 'connected';

const AGENT_STATUS: Record<AgentStatus, { label: string; dot: string }> = {
  checking: { label: 'Checking…', dot: 'bg-fg-4' },
  missing: { label: 'Not installed', dot: 'bg-danger' },
  'signed-out': { label: 'Not signed in', dot: 'bg-warning' },
  connected: { label: 'Connected', dot: 'bg-success' },
};

const SIGN_IN_COMMANDS: Record<AgentKind, string> = {
  claude: 'claude auth login',
  codex: 'codex login',
  opencode: 'opencode auth login',
  antigravity: 'agy',
};

function agentStatus(entry: AgentAvailability | undefined): AgentStatus {
  if (!entry) return 'checking';
  if (!entry.version) return 'missing';
  return entry.account ? 'connected' : 'signed-out';
}

function AgentDetails({ entry }: { entry: AgentAvailability }) {
  const details = [
    ['Version', entry.version],
    ['Login method', entry.account?.method],
    ['Email', entry.account?.email],
    ['Organization', entry.account?.organization],
  ].filter((detail): detail is [string, string] => Boolean(detail[1]));
  if (!details.length) return null;
  return (
    <dl className="m-0 overflow-hidden rounded-sm border border-border-1 text-sm">
      {details.map(([label, value]) => (
        <div
          key={label}
          className="flex border-b border-border-1 last:border-b-0"
        >
          <dt className="w-40 flex-none bg-inset px-3 py-2 text-fg-3">
            {label}
          </dt>
          <dd className="m-0 min-w-0 truncate px-3 py-2 text-fg-1">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function AgentModel({
  state,
  entry,
}: {
  state: AppState;
  entry: AgentAvailability;
}) {
  const { settings } = state;
  const { agent } = entry;
  const label = AGENT_LABELS[agent];
  const models = accountModels(state, agent, settings.claudeAccount);
  const efforts = effortLevels(agent, models, settings.defaultModels[agent]);
  return (
    <Row
      title="Default model"
      description="Used for new chats with this agent."
    >
      <div className="flex gap-2">
        <Select
          ariaLabel={`${label} model`}
          className="w-44"
          options={models.map((model) => ({
            value: model.id,
            label: model.label,
          }))}
          value={settings.defaultModels[agent]}
          onChange={(model) =>
            update({
              defaultModels: { ...settings.defaultModels, [agent]: model },
            })
          }
        />
        {efforts.length ? (
          <Select
            ariaLabel={`${label} effort`}
            className="w-28"
            options={[...efforts]}
            value={settings.defaultEffort[agent]}
            onChange={(effort) =>
              update({
                defaultEffort: { ...settings.defaultEffort, [agent]: effort },
              })
            }
          />
        ) : null}
      </div>
    </Row>
  );
}

function AgentSetup({
  agent,
  status,
}: {
  agent: AgentKind;
  status: AgentStatus;
}) {
  if (status === 'missing')
    return (
      <p className="my-4 text-xs text-fg-3">
        Install the {AGENT_LABELS[agent]} CLI so it is on your PATH, then press
        Refresh.
      </p>
    );
  if (status === 'signed-out')
    return (
      <p className="my-4 text-xs text-fg-3">
        Run <code className="font-mono">{SIGN_IN_COMMANDS[agent]}</code> in a
        terminal, then press Refresh.
      </p>
    );
  return null;
}

function AgentTab({ state, agent }: { state: AppState; agent: AgentKind }) {
  const entry = agentEntry(state, agent);
  const status = agentStatus(entry);
  return (
    <div className="border-b border-border-1">
      <div className="flex items-center justify-between py-4">
        <span className="inline-flex items-center gap-2 text-sm text-fg-1">
          <span
            className={cn('size-2 rounded-full', AGENT_STATUS[status].dot)}
          />
          {AGENT_STATUS[status].label}
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon="rotate-cw"
          onClick={() => api.refreshAgents()}
        >
          Refresh
        </Button>
      </div>
      {entry ? <AgentDetails entry={entry} /> : null}
      {entry && status === 'connected' ? (
        <AgentModel state={state} entry={entry} />
      ) : (
        <AgentSetup agent={agent} status={status} />
      )}
    </div>
  );
}

export function AgentModelsRow({ state }: { state: AppState }) {
  const [agent, setAgent] = useState<AgentKind>(AGENT_KINDS[0]);
  return (
    <div className="pt-2">
      <Tabs
        tabs={AGENT_KINDS.map((kind) => ({
          id: kind,
          label: AGENT_LABELS[kind],
        }))}
        value={agent}
        onChange={(id) => setAgent(id as AgentKind)}
      />
      <AgentTab state={state} agent={agent} />
    </div>
  );
}

function agentDetail(agent: AgentKind, entry: AgentAvailability | undefined) {
  const status = agentStatus(entry);
  if (status === 'missing')
    return `Not installed. Install the ${AGENT_LABELS[agent]} CLI so it is on your PATH.`;
  if (status === 'signed-out')
    return `Not signed in. Run “${SIGN_IN_COMMANDS[agent]}” in a terminal.`;
  if (status === 'checking') return AGENT_STATUS.checking.label;
  const account = entry?.account?.email ?? entry?.account?.organization;
  const signedIn = account ? `Signed in as ${account}.` : 'Signed in.';
  return `${signedIn} Version ${entry?.version}.`;
}

export function InstalledAgentsRow({ state }: { state: AppState }) {
  return AGENT_KINDS.map((agent) => (
    <Row
      key={agent}
      title={AGENT_LABELS[agent]}
      description={agentDetail(agent, agentEntry(state, agent))}
    >
      <Button
        size="sm"
        variant="secondary"
        aria-label={`Check ${AGENT_LABELS[agent]} again`}
        onClick={() => void api.refreshAgents()}
      >
        Check again
      </Button>
    </Row>
  ));
}

export function DefaultAgentRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('defaultAgent');
  const { settings } = state;
  const agents = AGENT_KINDS.filter((agent) => {
    const entry = agentEntry(state, agent);
    return agent === settings.defaultAgent || (entry && isAgentReady(entry));
  });
  return (
    <Row title={label} description={description}>
      <Select
        ariaLabel={label}
        className="w-48"
        options={agents.map((agent) => ({
          value: agent,
          label: AGENT_LABELS[agent],
        }))}
        value={settings.defaultAgent}
        onChange={(agent) => update({ defaultAgent: agent as AgentKind })}
      />
    </Row>
  );
}

const LOGIN_OPTION_VALUE = '';

function claudeLoginLabel(state: AppState): string {
  const email = agentEntry(state, 'claude')?.account?.email;
  return email ? `${CLAUDE_LOGIN_LABEL} (${email})` : CLAUDE_LOGIN_LABEL;
}

function AddClaudeAccount() {
  const [name, setName] = useState('');
  const [token, setToken] = useState('');
  const [adding, setAdding] = useState(false);
  const add = async () => {
    setAdding(true);
    const added = await api.addClaudeAccount(name, token).finally(() => {
      setAdding(false);
    });
    if (!reportFailure(added)) return;
    setName('');
    setToken('');
  };
  return (
    <div className="flex flex-col gap-2 pt-2">
      <Input
        label="Account name"
        value={name}
        placeholder="Team"
        onChange={(event) => setName(event.target.value)}
      />
      <Input
        label="Token"
        type="password"
        mono
        value={token}
        hint="Run claude setup-token in a terminal, sign in to this account in the browser it opens, and paste the token it prints."
        onChange={(event) => setToken(event.target.value)}
      />
      <div>
        <Button
          size="sm"
          variant="primary"
          icon="plus"
          disabled={adding || !name.trim() || !token.trim()}
          onClick={() => void add()}
        >
          Add account
        </Button>
      </div>
    </div>
  );
}

export function ClaudeAccountSelect({ state }: { state: AppState }) {
  const { label } = useRowText('claudeAccount');
  const { claudeAccounts, claudeAccount } = state.settings;
  return (
    <Select
      ariaLabel={label}
      className="w-72"
      options={[
        { value: LOGIN_OPTION_VALUE, label: claudeLoginLabel(state) },
        ...claudeAccounts.map((account) => ({
          value: account.id,
          label: account.name,
        })),
      ]}
      value={claudeAccount ?? LOGIN_OPTION_VALUE}
      onChange={(picked) => update({ claudeAccount: picked || null })}
    />
  );
}

export function ClaudeAccountsEditor({ state }: { state: AppState }) {
  return (
    <>
      {state.settings.claudeAccounts.map((account) => (
        <Row key={account.id} title={account.name}>
          <Button
            size="sm"
            variant="ghost"
            icon="trash-2"
            onClick={() => void api.removeClaudeAccount(account.id)}
          >
            Remove
          </Button>
        </Row>
      ))}
      <AddClaudeAccount />
    </>
  );
}

export function ClaudeAccountRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('claudeAccount');
  return (
    <BlockRow title={label} description={description}>
      <ClaudeAccountSelect state={state} />
      <ClaudeAccountsEditor state={state} />
    </BlockRow>
  );
}

async function setCommitSigning(signAgentCommits: boolean) {
  if (!signAgentCommits) return update({ signAgentCommits });
  if (reportFailure(await api.enableCommitSigning()))
    toast('Agent commits are now signed with the Korev key', 'success');
}

export function SignAgentCommitsRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('signAgentCommits');
  return (
    <Row title={label} description={description}>
      <Switch
        checked={state.settings.signAgentCommits}
        onChange={(signAgentCommits) => void setCommitSigning(signAgentCommits)}
      />
    </Row>
  );
}
