import { useEffect, useState, type ReactNode } from 'react';
import { Input, Select, Switch } from '../../../design-system';
import { modelChoices } from '../../../shared/format';
import { AGENT_LABELS, loadoutKey, type AppState } from '../../../shared/model';
import type { TeamAgent } from '../../../shared/teams';

const FIRST_COST_LIMIT = 10;
const COST_LIMIT_OFF =
  'Off. A mission runs until it is done, and you still see what it costs.';
const COST_LIMIT_ON =
  'When a mission costs this much, all agents pause and Korev asks you. Codex and Antigravity do not report a cost, so their work does not count.';

export function SectionTitle({
  title,
  about,
}: {
  title: string;
  about: string;
}) {
  return (
    <div className="mt-7 mb-2.5 flex flex-wrap items-baseline gap-x-2.5">
      <h2 className="m-0 text-md font-semibold text-fg-1">{title}</h2>
      <span className="text-xs text-fg-3">{about}</span>
    </div>
  );
}

export function NumberField({
  label,
  value,
  min,
  whole = true,
  disabled,
  prefix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  whole?: boolean;
  disabled?: boolean;
  prefix?: ReactNode;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const change = (next: string) => {
    setText(next);
    const number = Number(next);
    const isValid = next.trim() !== '' && number >= min;
    if (isValid && (!whole || Number.isInteger(number))) onChange(number);
  };
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-fg-2">
      {prefix}
      <Input
        type="number"
        aria-label={label}
        className="w-20"
        min={min}
        step={whole ? 1 : 'any'}
        disabled={disabled}
        value={text}
        onChange={(event) => change(event.target.value)}
        onBlur={() => setText(String(value))}
      />
    </span>
  );
}

export function costLimitText(cost: number | null): string {
  return cost === null ? COST_LIMIT_OFF : COST_LIMIT_ON;
}

export function CostLimitField({
  cost,
  disabled,
  onChange,
}: {
  cost: number | null;
  disabled?: boolean;
  onChange: (cost: number | null) => void;
}) {
  return (
    <span className="inline-flex h-control-md items-center gap-3">
      {cost === null ? null : (
        <NumberField
          label="Cost limit in dollars"
          prefix="$"
          value={cost}
          min={0.01}
          whole={false}
          disabled={disabled}
          onChange={onChange}
        />
      )}
      <Switch
        ariaLabel="Cost limit"
        checked={cost !== null}
        disabled={disabled}
        onChange={(on) => onChange(on ? FIRST_COST_LIMIT : null)}
      />
    </span>
  );
}

function agentOptions(state: AppState, { agent, model }: TeamAgent) {
  const known = modelChoices(state, agent).map((choice) => ({
    value: loadoutKey(choice.agent, choice.id),
    label: `${AGENT_LABELS[choice.agent]} · ${choice.label}`,
  }));
  const value = loadoutKey(agent, model);
  if (known.some((option) => option.value === value)) return known;
  const label = `${AGENT_LABELS[agent]} · ${model || 'default'}`;
  return [{ value, label }, ...known];
}

export function AgentField<T extends TeamAgent>({
  state,
  label,
  agent,
  disabled,
  onChange,
}: {
  state: AppState;
  label: string;
  agent: T;
  disabled?: boolean;
  onChange: (agent: T) => void;
}) {
  const choose = (key: string) => {
    const choice = modelChoices(state, agent.agent).find(
      (entry) => loadoutKey(entry.agent, entry.id) === key,
    );
    if (!choice) return;
    const effort = choice.agent === agent.agent ? agent.effort : '';
    onChange({ ...agent, agent: choice.agent, model: choice.id, effort });
  };
  return (
    <Select
      ariaLabel={label}
      className="min-w-0"
      options={agentOptions(state, agent)}
      value={loadoutKey(agent.agent, agent.model)}
      disabled={disabled}
      onChange={choose}
    />
  );
}
