import type { ComponentType } from 'react';
import type { AppState } from '../../shared/model';
import type { CustomSettingKey } from '../../shared/settings-registry';
import { SHORTCUT_GROUPS } from '../../shared/shortcuts';
import {
  ConnectedDevicesRow,
  PairDeviceRow,
  RemoteAccessRow,
  RemotePortRow,
  TailscaleRow,
} from './remote-rows';
import {
  AgentModelsRow,
  ClaudeAccountRow,
  DefaultAgentRow,
  SignAgentCommitsRow,
} from './agent-rows';
import {
  AccentRow,
  CompactNavRow,
  DarkThemeRow,
  HideIdleReposRow,
  LightThemeRow,
  WideChatRow,
} from './appearance-rows';
import { LoadoutRow, SnippetsRow, VoiceModelRow } from './chat-rows';
import { SettingRow } from './controls';
import { EditorRow, ImportConductorRow, SoundFileRow } from './general-rows';
import {
  isRowShown,
  searchSections,
  type ExtraRowId,
  type RowId,
  type SettingsGroup,
  type SettingsSection,
} from './layout';
import {
  BriefingLanguageRow,
  ExplainModelRow,
  ReviewModelRow,
} from './pull-request-rows';

type CustomRowId = CustomSettingKey | ExtraRowId;

function ShortcutsRow() {
  return (
    <div className="flex flex-col gap-6">
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group.title} aria-label={group.title}>
          <h3 className="m-0 mb-2 type-overline text-fg-4">{group.title}</h3>
          <div className="grid grid-cols-[140px_1fr] gap-y-2 text-sm">
            {group.shortcuts.map((shortcut) => (
              <div key={shortcut.label} className="contents">
                <span className="font-mono text-xs text-fg-2">
                  {shortcut.keys}
                </span>
                <span className="text-fg-1">{shortcut.label}</span>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

const CUSTOM_ROWS: Record<CustomRowId, ComponentType<{ state: AppState }>> = {
  darkTheme: DarkThemeRow,
  lightTheme: LightThemeRow,
  accentColor: AccentRow,
  compactNav: CompactNavRow,
  hideIdleRepos: HideIdleReposRow,
  wideChat: WideChatRow,
  defaultAgent: DefaultAgentRow,
  claudeAccount: ClaudeAccountRow,
  agentModels: AgentModelsRow,
  signAgentCommits: SignAgentCommitsRow,
  loadout: LoadoutRow,
  snippets: SnippetsRow,
  voiceModel: VoiceModelRow,
  reviewModel: ReviewModelRow,
  explainModel: ExplainModelRow,
  briefingLanguage: BriefingLanguageRow,
  notificationSoundFile: SoundFileRow,
  editor: EditorRow,
  importConductor: ImportConductorRow,
  remoteAccess: RemoteAccessRow,
  tailscale: TailscaleRow,
  remotePort: RemotePortRow,
  pairDevice: PairDeviceRow,
  connectedDevices: ConnectedDevicesRow,
  shortcuts: ShortcutsRow,
};

function isCustomRow(id: RowId): id is CustomRowId {
  return id in CUSTOM_ROWS;
}

function SettingsRowView({ id, state }: { id: RowId; state: AppState }) {
  if (!isRowShown(id, state.settings)) return null;
  if (!isCustomRow(id))
    return <SettingRow name={id} settings={state.settings} />;
  const CustomRow = CUSTOM_ROWS[id];
  return <CustomRow state={state} />;
}

function GroupView({
  group,
  state,
}: {
  group: SettingsGroup;
  state: AppState;
}) {
  return (
    <section aria-label={group.title} className="mt-8 first:mt-0">
      {group.title ? (
        <h2 className="m-0 mb-1 type-overline text-fg-4">{group.title}</h2>
      ) : null}
      {group.rows.map((id) => (
        <SettingsRowView key={id} id={id} state={state} />
      ))}
      {group.note ? (
        <p className="mt-3 mb-0 text-xs text-fg-3">{group.note}</p>
      ) : null}
    </section>
  );
}

export function SettingsSectionBody({
  section,
  state,
}: {
  section: SettingsSection;
  state: AppState;
}) {
  return (
    <>
      {section.groups.map((group, index) => (
        <GroupView key={group.title ?? index} group={group} state={state} />
      ))}
    </>
  );
}

export function SettingsSearchResults({
  query,
  state,
}: {
  query: string;
  state: AppState;
}) {
  const sections = searchSections(query);
  if (!sections.length)
    return (
      <p className="m-0 text-sm text-fg-3">No settings match “{query}”.</p>
    );
  return (
    <>
      {sections.map((section) => (
        <section
          key={section.id}
          aria-label={section.label}
          className="mb-10 last:mb-0"
        >
          <h2 className="m-0 mb-3 type-h3 text-fg-1">{section.label}</h2>
          <SettingsSectionBody section={section} state={state} />
        </section>
      ))}
    </>
  );
}
