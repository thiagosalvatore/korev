import { Select } from '../../design-system';
import { SYSTEM_BRIEFING_LANGUAGE } from '../../shared/explainer';
import { modelChoices } from '../../shared/format';
import {
  accountModels,
  AGENT_LABELS,
  chatClaudeAccount,
  DEFAULT_CLAUDE_ACCOUNT,
  effortLevels,
  fitModel,
  loadoutKey,
  reviewAndExplainModel,
  type AppState,
  type ModelSetting,
} from '../../shared/model';
import {
  accountName,
  CLAUDE_LOGIN_LABEL,
  LOGIN_ITEM_ID,
} from '../chat/ClaudeAccountPicker';
import { languageName, useVoiceLanguages } from '../explainer/speech';
import { BlockRow, Row, update, useRowText } from './controls';

const SAME_AS_CHATS = '';

type ModelSettingKey = 'reviewModel' | 'explainModel';

function accountValue(claudeAccount: string | null | undefined): string {
  if (claudeAccount === undefined) return DEFAULT_CLAUDE_ACCOUNT;
  return claudeAccount ?? LOGIN_ITEM_ID;
}

function accountOfValue(value: string): string | null | undefined {
  if (value === DEFAULT_CLAUDE_ACCOUNT) return undefined;
  return value === LOGIN_ITEM_ID ? null : value;
}

function TaskAccount({
  state,
  label,
  current,
  onChange,
}: {
  state: AppState;
  label: string;
  current: ModelSetting;
  onChange: (setting: ModelSetting) => void;
}) {
  const { settings } = state;
  if (current.agent !== 'claude' || !settings.claudeAccounts.length)
    return null;
  return (
    <Select
      ariaLabel={`${label} account`}
      className="w-40"
      options={[
        {
          value: DEFAULT_CLAUDE_ACCOUNT,
          label: `Default (${accountName(settings, settings.claudeAccount)})`,
        },
        { value: LOGIN_ITEM_ID, label: CLAUDE_LOGIN_LABEL },
        ...settings.claudeAccounts.map((account) => ({
          value: account.id,
          label: account.name,
        })),
      ]}
      value={accountValue(current.claudeAccount)}
      onChange={(value) => onChange(onAccount(state, current, value))}
    />
  );
}

function onAccount(
  state: AppState,
  current: ModelSetting,
  value: string,
): ModelSetting {
  const claudeAccount = accountOfValue(value);
  const account = chatClaudeAccount(
    { agent: current.agent, claudeAccount },
    state.settings,
  );
  return {
    ...current,
    claudeAccount,
    ...fitModel(
      accountModels(state, current.agent, account),
      current,
      state.settings.defaultModels[current.agent],
    ),
  };
}

export function ModelSettingPicker({
  state,
  label,
  noChoice = 'Same as chats',
  picksAccount = true,
  current,
  save,
}: {
  state: AppState;
  label: string;
  noChoice?: string | null;
  picksAccount?: boolean;
  current: ModelSetting | null;
  save: (value: ModelSetting | null) => void;
}) {
  const { defaultAgent, defaultEffort } = state.settings;
  const choices = modelChoices(
    state,
    current?.agent ?? defaultAgent,
    current?.claudeAccount,
  );
  const choose = (key: string) => {
    const choice = choices.find(
      (entry) => loadoutKey(entry.agent, entry.id) === key,
    );
    save(
      choice
        ? {
            agent: choice.agent,
            model: choice.id,
            effort: defaultEffort[choice.agent],
            claudeAccount: current?.claudeAccount,
          }
        : null,
    );
  };
  return (
    <div className="flex gap-2">
      <Select
        ariaLabel={label}
        className="w-56"
        options={[
          ...(noChoice === null
            ? []
            : [{ value: SAME_AS_CHATS, label: noChoice }]),
          ...choices.map((choice) => ({
            value: loadoutKey(choice.agent, choice.id),
            label: `${AGENT_LABELS[choice.agent]} · ${choice.label}`,
          })),
        ]}
        value={
          current ? loadoutKey(current.agent, current.model) : SAME_AS_CHATS
        }
        onChange={choose}
      />
      {current ? (
        <>
          {picksAccount ? (
            <TaskAccount
              state={state}
              label={label}
              current={current}
              onChange={save}
            />
          ) : null}
          <Select
            ariaLabel={`${label} effort`}
            className="w-28"
            options={[...effortLevels(current.agent, choices, current.model)]}
            value={current.effort}
            onChange={(effort) => save({ ...current, effort })}
          />
        </>
      ) : null}
    </div>
  );
}

function TaskModel({
  state,
  setting,
  current,
  save,
}: {
  state: AppState;
  setting: ModelSettingKey;
  current: ModelSetting | null;
  save: (value: ModelSetting | null) => void;
}) {
  const { label, description } = useRowText(setting);
  return (
    <BlockRow title={label} description={description}>
      <ModelSettingPicker
        state={state}
        label={label}
        current={current}
        save={save}
      />
    </BlockRow>
  );
}

export function ReviewModelRow({ state }: { state: AppState }) {
  return (
    <TaskModel
      state={state}
      setting="reviewModel"
      current={state.settings.reviewModel}
      save={(reviewModel) => update({ reviewModel })}
    />
  );
}

export function ExplainModelRow({ state }: { state: AppState }) {
  return (
    <TaskModel
      state={state}
      setting="explainModel"
      current={state.settings.explainModel}
      save={(explainModel) => update({ explainModel })}
    />
  );
}

export function ReviewAndExplainModelRow({ state }: { state: AppState }) {
  return (
    <TaskModel
      state={state}
      setting="reviewModel"
      current={reviewAndExplainModel(state.settings)}
      save={(model) => update({ reviewModel: model, explainModel: model })}
    />
  );
}

export function BriefingLanguageRow({ state }: { state: AppState }) {
  const { label, description } = useRowText('briefingLanguage');
  const value = state.settings.briefingLanguage;
  const voices = useVoiceLanguages();
  const languages =
    value && !voices.includes(value) ? [value, ...voices] : voices;
  return (
    <Row title={label} description={description}>
      <Select
        ariaLabel={label}
        className="w-56"
        options={[
          { value: SYSTEM_BRIEFING_LANGUAGE, label: 'Same as this Mac' },
          ...languages.map((code) => ({
            value: code,
            label: languageName(code),
          })),
        ]}
        value={value}
        onChange={(briefingLanguage) => update({ briefingLanguage })}
      />
    </Row>
  );
}
