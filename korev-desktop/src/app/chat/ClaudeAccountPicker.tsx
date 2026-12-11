import { Icon } from '../../design-system';
import {
  chatClaudeAccount,
  DEFAULT_CLAUDE_ACCOUNT,
  type AgentKind,
  type ChatSession,
  type Settings,
} from '../../shared/model';
import { api } from '../bridge';
import { Menu } from '../ui/Menu';
import { CHIP } from './ComposerToolbar';

export const CLAUDE_LOGIN_LABEL = 'Claude login';
export const LOGIN_ITEM_ID = 'login';

export function accountName(
  settings: Settings,
  accountId: string | null,
): string {
  return (
    settings.claudeAccounts.find((account) => account.id === accountId)?.name ??
    CLAUDE_LOGIN_LABEL
  );
}

export function ClaudeAccountPicker({
  session,
  settings,
}: {
  session: ChatSession;
  settings: Settings;
}) {
  return (
    <ClaudeAccountMenu
      agent={session.agent}
      claudeAccount={session.claudeAccount}
      settings={settings}
      onChange={(claudeAccount) =>
        void api.updateSession(session.id, {
          claudeAccount:
            claudeAccount === undefined
              ? DEFAULT_CLAUDE_ACCOUNT
              : claudeAccount,
        })
      }
    />
  );
}

export function ClaudeAccountMenu({
  agent,
  claudeAccount,
  settings,
  onChange,
}: {
  agent: AgentKind;
  claudeAccount: string | null | undefined;
  settings: Settings;
  onChange(claudeAccount: string | null | undefined): void;
}) {
  if (agent !== 'claude' || !settings.claudeAccounts.length) return null;
  const accounts = [
    { id: null, name: CLAUDE_LOGIN_LABEL },
    ...settings.claudeAccounts,
  ];
  return (
    <Menu
      label="Claude account"
      side="top"
      items={[
        {
          id: DEFAULT_CLAUDE_ACCOUNT,
          label: `Default (${accountName(settings, settings.claudeAccount)})`,
          checked: claudeAccount === undefined,
          onSelect: () => onChange(undefined),
        },
        ...accounts.map((account) => ({
          id: account.id ?? LOGIN_ITEM_ID,
          label: account.name,
          checked: claudeAccount === account.id,
          onSelect: () => onChange(account.id),
        })),
      ]}
      trigger={({ toggle }) => (
        <button
          type="button"
          aria-label="Claude account"
          title="Claude account"
          className={CHIP}
          onClick={toggle}
        >
          <Icon name="user-round" size={13} />
          {accountName(
            settings,
            chatClaudeAccount({ agent, claudeAccount }, settings),
          )}
        </button>
      )}
    />
  );
}
