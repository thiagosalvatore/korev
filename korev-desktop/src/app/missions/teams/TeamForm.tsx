import { useState, type ReactNode } from 'react';
import {
  Button,
  cn,
  Icon,
  IconButton,
  Select,
  Switch,
  type IconName,
} from '../../../design-system';
import { effortLevels, type AppState } from '../../../shared/model';
import { modelChoices } from '../../../shared/format';
import {
  type AddAgents,
  type Joins,
  type Team,
  type TeamAgent,
  type TeamCheck,
  type TeamCheckTime,
  type TeamRole,
} from '../../../shared/teams';
import { openSettings } from '../../actions';
import { REPOSITORIES_PAGE } from '../../settings/pages';
import {
  AgentField,
  CostLimitField,
  costLimitText,
  NumberField,
  SectionTitle,
} from './fields';
import {
  ADD_AGENTS_LABELS,
  CHECK_TIME_LABELS,
  JOINS_LABELS,
  optionsOf,
  repoName,
  roleIcon,
} from './labels';

const TABLE =
  'overflow-hidden rounded-lg border border-border-1 bg-surface [&>*:last-child]:border-b-0';
const ROW = 'grid items-center gap-2.5 border-b border-border-1 px-3 py-2.5';
const AGENT_ROW = `${ROW} grid-cols-[120px_minmax(0,1fr)_150px_112px_84px] max-[1100px]:grid-cols-[96px_minmax(0,1fr)_136px_104px_76px] max-[1100px]:gap-2`;
const CHECK_ROW = `${ROW} grid-cols-[130px_minmax(0,1fr)_150px_28px]`;
export const GHOST_INPUT =
  'min-w-0 rounded-sm border border-transparent bg-transparent text-fg-1 outline-none placeholder:text-fg-4 enabled:hover:border-border-2 focus:border-accent-border focus:shadow-halo';
const TEXT_AREA =
  'w-full resize-y rounded-sm border border-border-2 bg-inset px-3 py-2.5 text-sm text-fg-1 outline-none focus:border-accent-border';

const LEAD_KEY = 'lead';
const DEFAULT_EFFORT = '';
const CAN_EDIT = 'edit';
const READ_ONLY = 'read';
const CAN_OPTIONS = [
  { value: CAN_EDIT, label: 'Edit code' },
  { value: READ_ONLY, label: 'Read-only' },
];

export interface TeamFormProps {
  state: AppState;
  team: Team;
  repoId: string | null;
  prompts: Record<string, string>;
  sharedWith: (promptFile: string) => string[];
  readOnly: boolean;
  onChange: (team: Team) => void;
  onPromptFile: (file: string, text: string) => void;
}

function replaced<T>(list: T[], index: number, item: T): T[] {
  return list.map((entry, position) => (position === index ? item : entry));
}

const without = <T,>(list: T[], index: number) =>
  list.filter((_, position) => position !== index);

function withoutRole(team: Team, index: number): Team {
  const roles = without(team.roles, index);
  return { ...team, roles, addAgents: roles.length ? team.addAgents : 'never' };
}

function AgentDetails<T extends TeamAgent>({
  form: { state, prompts, sharedWith, readOnly, onPromptFile },
  name,
  agent,
  onChange,
}: {
  form: TeamFormProps;
  name: string;
  agent: T;
  onChange: (agent: T) => void;
}) {
  const isFile = Object.hasOwn(prompts, agent.prompt);
  const others = isFile ? sharedWith(agent.prompt) : [];
  const levels = effortLevels(
    agent.agent,
    modelChoices(state, agent.agent).filter(
      (choice) => choice.agent === agent.agent,
    ),
    agent.model,
  );
  const efforts = [...new Set([...levels, agent.effort])].filter(Boolean);
  return (
    <div className="flex flex-col gap-2 border-b border-border-1 bg-raised px-3 pt-1 pb-3.5">
      <div className="flex flex-wrap items-center gap-x-2.5 text-xs text-fg-3">
        {isFile ? (
          <span className="font-mono text-fg-2">{agent.prompt}</span>
        ) : null}
        {others.length ? (
          <span className="text-warning-text">
            Editing this file also changes {others.join(', ')}
          </span>
        ) : null}
        <span className="flex-1">
          {name === LEAD_KEY
            ? 'The lead gets this as its instructions'
            : `Every ${name || 'agent'} gets this as its instructions`}
        </span>
        {efforts.length ? (
          <span className="flex items-center gap-2">
            Effort
            <Select
              ariaLabel={`Effort of ${name}`}
              className="w-32"
              options={[
                { value: DEFAULT_EFFORT, label: 'Your default' },
                ...efforts,
              ]}
              value={agent.effort}
              disabled={readOnly}
              onChange={(effort) => onChange({ ...agent, effort })}
            />
          </span>
        ) : null}
      </div>
      <textarea
        aria-label={`Prompt of ${name}`}
        rows={5}
        className={TEXT_AREA}
        disabled={readOnly}
        value={isFile ? prompts[agent.prompt] : agent.prompt}
        onChange={({ target }) =>
          isFile
            ? onPromptFile(agent.prompt, target.value)
            : onChange({ ...agent, prompt: target.value })
        }
      />
    </div>
  );
}

function DetailsButton({
  name,
  open,
  onToggle,
}: {
  name: string;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      className="px-1.5 aria-expanded:bg-active aria-expanded:text-fg-1"
      aria-label={`Prompt and effort of ${name}`}
      aria-expanded={open}
      onClick={onToggle}
    >
      Prompt
    </Button>
  );
}

function RoleFields({
  form: { state, team, readOnly, onChange },
  index,
  onRemove,
  children,
}: {
  form: TeamFormProps;
  index: number;
  onRemove: () => void;
  children: ReactNode;
}) {
  const role = team.roles[index];
  const change = (patch: Partial<TeamRole>) =>
    onChange({
      ...team,
      roles: replaced(team.roles, index, { ...role, ...patch }),
    });
  return (
    <div className={AGENT_ROW}>
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon
          name={roleIcon(role.id)}
          size={14}
          className="flex-none text-accent-text"
        />
        <input
          aria-label={`Name of agent ${index + 1}`}
          className={cn(GHOST_INPUT, 'h-7 w-full px-1.5 text-sm font-semibold')}
          disabled={readOnly}
          value={role.id}
          placeholder="name"
          onChange={(event) => change({ id: event.target.value })}
        />
      </span>
      <AgentField
        state={state}
        label={`Model of ${role.id}`}
        agent={role}
        disabled={readOnly}
        onChange={change}
      />
      <Select
        ariaLabel={`When ${role.id} joins`}
        options={optionsOf(JOINS_LABELS)}
        value={role.joins}
        disabled={readOnly}
        onChange={(joins) => change({ joins: joins as Joins })}
      />
      <Select
        ariaLabel={`What ${role.id} can do`}
        options={CAN_OPTIONS}
        value={role.canEdit ? CAN_EDIT : READ_ONLY}
        disabled={readOnly}
        onChange={(can) => change({ canEdit: can === CAN_EDIT })}
      />
      <span className="flex items-center justify-end">
        {children}
        {readOnly ? null : (
          <IconButton
            icon="x"
            size="sm"
            label={`Remove ${role.id}`}
            onClick={onRemove}
          />
        )}
      </span>
    </div>
  );
}

function Agents({ form }: { form: TeamFormProps }) {
  const { state, team, readOnly, onChange } = form;
  const [open, setOpen] = useState<number | typeof LEAD_KEY | null>(null);
  const toggle = (key: number | typeof LEAD_KEY) =>
    setOpen((current) => (current === key ? null : key));
  const addRole = () => {
    onChange({
      ...team,
      addAgents: team.addAgents === 'never' ? 'ask' : team.addAgents,
      roles: [
        ...team.roles,
        {
          ...team.lead,
          prompt: '',
          id: '',
          joins: 'each-task',
          canEdit: false,
        },
      ],
    });
    setOpen(team.roles.length);
  };
  const setLead = (lead: TeamAgent) => onChange({ ...team, lead });
  return (
    <section aria-label="Agents">
      <SectionTitle
        title="Agents"
        about="you talk to the lead, and the lead gives work to the others"
      />
      <div className={TABLE}>
        <div className={cn(AGENT_ROW, 'bg-app py-1.5 text-xs text-fg-3')}>
          <span>Role</span>
          <span>Agent and model</span>
          <span>Joins</span>
          <span>Can</span>
        </div>
        <div className={AGENT_ROW}>
          <span className="flex items-center gap-1.5 text-sm font-semibold text-fg-1">
            <Icon name="compass" size={14} className="text-fg-2" />
            <span className="px-1.5">lead</span>
          </span>
          <AgentField
            state={state}
            label="Model of the lead"
            agent={team.lead}
            disabled={readOnly}
            onChange={setLead}
          />
          <span className="px-2.5 text-sm text-fg-3">Always</span>
          <span className="px-2.5 text-sm text-fg-3">Plans</span>
          <span className="flex justify-end pr-6">
            <DetailsButton
              name="the lead"
              open={open === LEAD_KEY}
              onToggle={() => toggle(LEAD_KEY)}
            />
          </span>
        </div>
        {open === LEAD_KEY ? (
          <AgentDetails
            form={form}
            name={LEAD_KEY}
            agent={team.lead}
            onChange={setLead}
          />
        ) : null}
        {team.roles.map((role, index) => (
          // oxlint-disable-next-line react/no-array-index-key
          <div key={index} className="contents">
            <RoleFields
              form={form}
              index={index}
              onRemove={() => {
                setOpen(null);
                onChange(withoutRole(team, index));
              }}
            >
              <DetailsButton
                name={role.id}
                open={open === index}
                onToggle={() => toggle(index)}
              />
            </RoleFields>
            {open === index ? (
              <AgentDetails
                form={form}
                name={role.id}
                agent={role}
                onChange={(next) =>
                  onChange({
                    ...team,
                    roles: replaced(team.roles, index, next),
                  })
                }
              />
            ) : null}
          </div>
        ))}
        {readOnly ? null : (
          <div className="px-2 py-2">
            <Button size="sm" variant="ghost" icon="plus" onClick={addRole}>
              Add a role
            </Button>
          </div>
        )}
      </div>
      {team.roles.length ? (
        <label className="mt-2.5 flex flex-wrap items-center gap-2 text-sm text-fg-2">
          Before the lead adds agents
          <Select
            ariaLabel="Before the lead adds agents"
            className="w-64"
            options={optionsOf(ADD_AGENTS_LABELS)}
            value={team.addAgents}
            disabled={readOnly}
            onChange={(addAgents) =>
              onChange({ ...team, addAgents: addAgents as AddAgents })
            }
          />
        </label>
      ) : null}
    </section>
  );
}

function Step({
  icon,
  title,
  about,
  on,
  disabled,
  note,
  onChange,
}: {
  icon: IconName;
  title: string;
  about: string;
  on: boolean;
  disabled?: boolean;
  note?: string;
  onChange?: (on: boolean) => void;
}) {
  return (
    <div className="flex min-w-0 flex-1 basis-44 flex-col gap-1.5 bg-surface px-3.5 py-3">
      <div className="flex h-5 items-center gap-2 text-sm">
        <Icon name={icon} size={14} className="flex-none text-fg-2" />
        <span
          className={cn('flex-1 font-semibold', on ? 'text-fg-1' : 'text-fg-3')}
        >
          {title}
        </span>
        {note ? (
          <span className="text-xs text-fg-3">{note}</span>
        ) : (
          <Switch
            ariaLabel={title}
            checked={on}
            disabled={disabled}
            onChange={onChange}
          />
        )}
      </div>
      <p className="m-0 text-xs text-fg-3">{about}</p>
    </div>
  );
}

function Steps({
  form: { team, readOnly, onChange },
}: {
  form: TeamFormProps;
}) {
  const { steps } = team;
  const change = (patch: Partial<Team['steps']>) =>
    onChange({ ...team, steps: { ...steps, ...patch } });
  return (
    <section aria-label="Steps">
      <SectionTitle
        title="Steps"
        about="what happens to every task, in this order"
      />
      <div className="flex flex-wrap gap-px overflow-hidden rounded-lg border border-border-1 bg-border-1">
        <Step
          icon="code"
          title="Build"
          about="An agent works in its own copy of the code."
          on
          note="always"
        />
        <Step
          icon="shield-check"
          title="Checks"
          about={
            steps.checks
              ? 'Korev runs the commands below. A failure goes back to the agent.'
              : 'Off. Nothing is tested before the review.'
          }
          on={steps.checks}
          disabled={readOnly}
          onChange={(checks) => change({ checks })}
        />
        <Step
          icon="eye"
          title="Review"
          about={
            steps.review
              ? 'Another agent reads the change after the checks pass.'
              : 'Off. No other agent reads the change.'
          }
          on={steps.review}
          disabled={readOnly}
          onChange={(review) => change({ review })}
        />
        <Step
          icon="git-merge"
          title="Merge"
          about="You merge the work when it is done."
          on
          note="you"
        />
      </div>
      <label className="mt-2.5 flex items-center gap-2 text-sm text-fg-2">
        Attempts before it asks you
        <NumberField
          label="Attempts before it asks you"
          value={steps.attempts}
          min={1}
          disabled={readOnly}
          onChange={(attempts) => change({ attempts })}
        />
      </label>
    </section>
  );
}

function Checks({ form }: { form: TeamFormProps }) {
  const { state, team, repoId, readOnly, onChange } = form;
  const setChecks = (checks: TeamCheck[]) => onChange({ ...team, checks });
  const repo = repoName(state, repoId);
  return (
    <section aria-label="Checks">
      <SectionTitle
        title="Checks"
        about="commands that must succeed · Korev runs them, not the agent"
      />
      <div className={TABLE}>
        <div className={cn(ROW, 'grid-cols-[minmax(0,1fr)_auto]')}>
          <span className="px-1.5">
            <span className="block text-sm font-semibold text-fg-1">
              Every check of {repo || 'the repository it works in'}
            </span>
            <span className="block text-xs text-fg-3">
              {repo
                ? 'They run for every team'
                : 'Each repository has its own list'}
            </span>
          </span>
          <Button
            size="sm"
            onClick={() =>
              openSettings(repoId ? `repo:${repoId}` : REPOSITORIES_PAGE)
            }
          >
            See or find checks
          </Button>
        </div>
        {team.checks.map((check, index) => {
          const change = (patch: Partial<TeamCheck>) =>
            setChecks(replaced(team.checks, index, { ...check, ...patch }));
          const position = index + 1;
          return (
            // oxlint-disable-next-line react/no-array-index-key
            <div key={index} className={CHECK_ROW}>
              <input
                aria-label={`Name of check ${position}`}
                className={cn(GHOST_INPUT, 'h-7 px-1.5 text-sm font-semibold')}
                placeholder="name"
                disabled={readOnly}
                value={check.name}
                onChange={(event) => change({ name: event.target.value })}
              />
              <input
                aria-label={`Command of check ${position}`}
                className="h-7 min-w-0 rounded-sm border border-border-2 bg-inset px-2.5 font-mono text-xs text-fg-1 outline-none placeholder:text-fg-4 focus:border-accent-border"
                placeholder="command that must exit 0"
                disabled={readOnly}
                value={check.run}
                onChange={(event) => change({ run: event.target.value })}
              />
              <Select
                ariaLabel={`When check ${position} runs`}
                options={optionsOf(CHECK_TIME_LABELS)}
                value={check.when}
                disabled={readOnly}
                onChange={(when) => change({ when: when as TeamCheckTime })}
              />
              {readOnly ? null : (
                <IconButton
                  icon="x"
                  size="sm"
                  label={`Remove check ${position}`}
                  onClick={() => setChecks(without(team.checks, index))}
                />
              )}
            </div>
          );
        })}
        {readOnly ? null : (
          <div className="px-2 py-2">
            <Button
              size="sm"
              variant="ghost"
              icon="plus"
              onClick={() =>
                setChecks([
                  ...team.checks,
                  { name: '', run: '', when: 'each-task' },
                ])
              }
            >
              Add a check only for this team
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function LimitCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-surface px-3.5 py-3">
      {children}
    </div>
  );
}

function Limits({
  form: { team, readOnly, onChange },
}: {
  form: TeamFormProps;
}) {
  const { limits } = team;
  const change = (patch: Partial<Team['limits']>) =>
    onChange({ ...team, limits: { ...limits, ...patch } });
  return (
    <section aria-label="Limits">
      <SectionTitle
        title="Limits"
        about="at a limit, all agents pause and Korev asks you"
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-2.5">
        <LimitCard>
          <span className="text-xs text-fg-3">Agents at once</span>
          <NumberField
            label="Agents at once"
            value={limits.agents}
            min={0}
            disabled={readOnly}
            onChange={(agents) => change({ agents })}
          />
        </LimitCard>
        <LimitCard>
          <span className="text-xs text-fg-3">Messages between agents</span>
          <NumberField
            label="Messages between agents"
            value={limits.messages}
            min={0}
            disabled={readOnly}
            onChange={(messages) => change({ messages })}
          />
        </LimitCard>
        <LimitCard>
          <span className="text-xs text-fg-3">Cost limit per mission</span>
          <CostLimitField
            cost={limits.cost}
            disabled={readOnly}
            onChange={(cost) => change({ cost })}
          />
          <p className="m-0 text-xs text-fg-3">{costLimitText(limits.cost)}</p>
        </LimitCard>
      </div>
    </section>
  );
}

export function TeamForm(form: TeamFormProps) {
  return (
    <>
      <Agents form={form} />
      <Steps form={form} />
      <Checks form={form} />
      <Limits form={form} />
    </>
  );
}
