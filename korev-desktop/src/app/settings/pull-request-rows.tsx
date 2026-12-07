import { Select } from '../../design-system';
import { SYSTEM_BRIEFING_LANGUAGE } from '../../shared/explainer';
import { modelChoices } from '../../shared/format';
import {
  AGENT_LABELS,
  effortLevels,
  loadoutKey,
  type AppState,
} from '../../shared/model';
import { settingRow } from '../../shared/settings-registry';
import { languageName, useVoiceLanguages } from '../explainer/speech';
import { Row, update } from './controls';

const SAME_AS_CHATS = '';

type ModelSettingKey = 'reviewModel' | 'explainModel';

function TaskModel({
  state,
  setting,
}: {
  state: AppState;
  setting: ModelSettingKey;
}) {
  const { label, description } = settingRow(setting);
  const { defaultAgent, defaultEffort } = state.settings;
  const current = state.settings[setting];
  const choices = modelChoices(state, current?.agent ?? defaultAgent);
  const choose = (key: string) => {
    const choice = choices.find(
      (entry) => loadoutKey(entry.agent, entry.id) === key,
    );
    update({
      [setting]: choice
        ? {
            agent: choice.agent,
            model: choice.id,
            effort: defaultEffort[choice.agent],
          }
        : null,
    });
  };
  return (
    <Row title={label} description={description}>
      <div className="flex gap-2">
        <Select
          ariaLabel={label}
          className="w-56"
          options={[
            { value: SAME_AS_CHATS, label: 'Same as chats' },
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
          <Select
            ariaLabel={`${label} effort`}
            className="w-28"
            options={[...effortLevels(current.agent, choices, current.model)]}
            value={current.effort}
            onChange={(effort) => update({ [setting]: { ...current, effort } })}
          />
        ) : null}
      </div>
    </Row>
  );
}

export function ReviewModelRow({ state }: { state: AppState }) {
  return <TaskModel state={state} setting="reviewModel" />;
}

export function ExplainModelRow({ state }: { state: AppState }) {
  return <TaskModel state={state} setting="explainModel" />;
}

export function BriefingLanguageRow({ state }: { state: AppState }) {
  const { label, description } = settingRow('briefingLanguage');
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
