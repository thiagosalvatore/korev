import type { ComponentType } from 'react';
import type { AppState } from '../../shared/model';
import type {
  CustomSettingKey,
  ShownSettingKey,
} from '../../shared/settings-registry';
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
  InstalledAgentsRow,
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
import { DefaultTeamRow } from './page-rows';
import { SettingRow } from './controls';
import { EditorRow, ImportConductorRow, SoundFileRow } from './general-rows';
import {
  isRowShown,
  type ExtraRowId,
  type RowId,
  type SettingsGroup,
  type SettingsPageLayout,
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

type RowComponent = ComponentType<{ state: AppState }>;

export type RowComponents = { [Id in RowId]?: RowComponent };

const CUSTOM_ROWS: Record<CustomRowId, RowComponent> = {
  darkTheme: DarkThemeRow,
  lightTheme: LightThemeRow,
  accentColor: AccentRow,
  compactNav: CompactNavRow,
  hideIdleRepos: HideIdleReposRow,
  wideChat: WideChatRow,
  defaultAgent: DefaultAgentRow,
  claudeAccount: ClaudeAccountRow,
  agentModels: AgentModelsRow,
  defaultTeam: DefaultTeamRow,
  installedAgents: InstalledAgentsRow,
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

const OVERLINE_TITLE = 'm-0 mb-1 type-overline text-fg-4';

export interface SectionLook {
  titleClass?: string;
  rows?: RowComponents;
}

function SettingsRowView({
  id,
  state,
  rows,
}: {
  id: RowId;
  state: AppState;
  rows?: RowComponents;
}) {
  if (!isRowShown(id, state.settings)) return null;
  const CustomRow = rows?.[id] ?? (CUSTOM_ROWS as RowComponents)[id] ?? null;
  if (CustomRow) return <CustomRow state={state} />;
  return <SettingRow name={id as ShownSettingKey} settings={state.settings} />;
}

function GroupView({
  group,
  state,
  look,
}: {
  group: SettingsGroup;
  state: AppState;
  look: SectionLook;
}) {
  return (
    <section aria-label={group.title} className="mt-8 first:mt-0">
      {group.title ? (
        <h2 className={look.titleClass ?? OVERLINE_TITLE}>{group.title}</h2>
      ) : null}
      {group.rows.map((id) => (
        <SettingsRowView key={id} id={id} state={state} rows={look.rows} />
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
  look = {},
}: {
  section: SettingsPageLayout;
  state: AppState;
  look?: SectionLook;
}) {
  return section.groups.map((group, index) => (
    <GroupView
      key={group.title ?? index}
      group={group}
      state={state}
      look={look}
    />
  ));
}

export function SettingsSearchResults({
  query,
  sections,
  state,
  look,
}: {
  query: string;
  sections: SettingsPageLayout[];
  state: AppState;
  look?: SectionLook;
}) {
  if (!sections.length)
    return (
      <p className="m-0 text-sm text-fg-3">No settings match “{query}”.</p>
    );
  return sections.map((section) => (
    <section
      key={section.id}
      aria-label={section.label}
      className="mb-10 last:mb-0"
    >
      <h2 className="m-0 mb-3 type-h3 text-fg-1">{section.label}</h2>
      <SettingsSectionBody section={section} state={state} look={look} />
    </section>
  ));
}
