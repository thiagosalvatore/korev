import { Button, Select } from '../../../design-system';
import { type AppState, type ModelSetting } from '../../../shared/model';
import {
  AUTO_TEAM_ID,
  type AddAgents,
  type AutoTeamChoices,
} from '../../../shared/teams';
import { openSettings } from '../../actions';
import { Row, update } from '../../settings/controls';
import { REPOSITORIES_PAGE } from '../../settings/pages';
import { ModelSettingPicker } from '../../settings/pull-request-rows';
import { CostLimitField, costLimitText, NumberField } from './fields';
import { ADD_AGENTS_LABELS, optionsOf } from './labels';
import { BackToTeams, FileTag, MakeDefault } from './TeamHeader';

const { never: _, ...AUTO_LABELS } = ADD_AGENTS_LABELS;

function saveLead(state: AppState, lead: ModelSetting | null) {
  if (!lead) return;
  const { defaultModels, defaultEffort } = state.settings;
  update({
    defaultAgent: lead.agent,
    defaultModels: { ...defaultModels, [lead.agent]: lead.model },
    defaultEffort: { ...defaultEffort, [lead.agent]: lead.effort },
  });
}

export function AutoPage({ state }: { state: AppState }) {
  const { settings } = state;
  const { autoTeam, defaultAgent } = settings;
  const save = (choices: Partial<AutoTeamChoices>) =>
    update({ autoTeam: { ...autoTeam, ...choices } });
  return (
    <>
      <BackToTeams />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 type-h2 text-fg-1">Auto</h1>
          <FileTag
            icon="bot"
            path="Built into Korev"
            about="You can change it, but not remove it"
          />
        </div>
        <MakeDefault state={state} id={AUTO_TEAM_ID} />
      </div>
      <p className="mt-4 mb-1.5 max-w-[720px] text-sm text-fg-2">
        Every mission starts with one agent. When the work splits into separate
        parts, it shows you a plan with more agents. Small work stays with one
        agent.
      </p>
      <p className="mt-0 mb-3 text-xs text-fg-3">
        Changes here save by themselves.
      </p>
      <Row
        title="Before it adds agents"
        description="You can edit the plan before anything starts."
      >
        <Select
          ariaLabel="Before it adds agents"
          className="w-64"
          options={optionsOf(AUTO_LABELS)}
          value={autoTeam.addAgents}
          onChange={(addAgents) => save({ addAgents: addAgents as AddAgents })}
        />
      </Row>
      <Row
        title="Lead"
        description="You talk to this one. It works alone on small missions and writes the plan for big ones. New chats use it too."
      >
        <ModelSettingPicker
          state={state}
          label="Lead"
          noChoice={null}
          picksAccount={false}
          current={{
            agent: defaultAgent,
            model: settings.defaultModels[defaultAgent],
            effort: settings.defaultEffort[defaultAgent],
          }}
          save={(lead) => saveLead(state, lead)}
        />
      </Row>
      <Row
        title="Added agents"
        description="Each one builds one task in its own copy of the code."
      >
        <ModelSettingPicker
          state={state}
          label="Added agents"
          noChoice="Same as the lead"
          current={autoTeam.builder}
          save={(builder) => save({ builder })}
        />
      </Row>
      <Row
        title="Reviewer"
        description="Reads every change after the checks pass. Also writes your briefings."
      >
        <ModelSettingPicker
          state={state}
          label="Reviewer"
          noChoice="Same as the lead"
          current={settings.reviewModel}
          save={(model) => update({ reviewModel: model, explainModel: model })}
        />
      </Row>
      <Row
        title="Checks"
        description="Auto runs the checks of the repository it works in."
      >
        <Button size="sm" onClick={() => openSettings(REPOSITORIES_PAGE)}>
          See or find checks
        </Button>
      </Row>
      <Row title="Most agents at once">
        <NumberField
          label="Most agents at once"
          value={autoTeam.agents}
          min={1}
          onChange={(agents) => save({ agents })}
        />
      </Row>
      <Row title="Cost limit" description={costLimitText(autoTeam.cost)}>
        <CostLimitField
          cost={autoTeam.cost}
          onChange={(cost) => save({ cost })}
        />
      </Row>
    </>
  );
}
