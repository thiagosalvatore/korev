import type { ReactNode } from 'react';
import { cn, Icon, IconButton } from '../../design-system';
import {
  AGENT_FEATURES,
  AGENT_LABELS,
  effortLevels,
  supportedEffort,
  type AgentKind,
  type ModelChoice,
  type TurnUsage,
} from '../../shared/model';
import { Menu, type MenuItem } from '../ui/Menu';
import { AGENT_ICONS } from '../agentIcons';
import { ContextMeter } from './ContextMeter';

export interface ComposerToolbarProps {
  agent: AgentKind;
  models: ModelChoice[];
  loadout: ModelChoice[];
  model: string;
  effort: string;
  fast: boolean;
  planMode: boolean;
  hasSnippets: boolean;
  running: boolean;
  canSend: boolean;
  sendHint?: string;
  usage?: TurnUsage;
  contextPicker?: ReactNode;
  accountPicker?: ReactNode;
  dictation?: ReactNode;
  controls?: ReactNode;
  extraItems?: MenuItem[];
  onAttach(): void;
  onInsertSnippet(): void;
  onModelChange(choice: ModelChoice): void;
  onEffortChange(effort: string): void;
  onFastChange(fast: boolean): void;
  onPlanModeChange?(planMode: boolean): void;
  onSend(): void;
  onStop?(): void;
}

export const CHIP =
  'flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border-0 bg-transparent px-2 text-xs whitespace-nowrap text-fg-3 hover:bg-hover hover:text-fg-1';

export const QUEUED_HINT = 'Queued until the agent finishes';

function sendHint(props: ComposerToolbarProps): string | null {
  if (!props.canSend) return null;
  if (props.sendHint) return props.sendHint;
  if (!props.running) return null;
  return AGENT_FEATURES[props.agent].interactive
    ? 'Steers the running agent'
    : QUEUED_HINT;
}

function planItems({
  planMode,
  onPlanModeChange,
}: ComposerToolbarProps): MenuItem[] {
  if (!onPlanModeChange) return [];
  return [
    {
      id: 'plan',
      label: 'Plan mode',
      icon: 'list-checks',
      hint: '⇧Tab',
      checked: planMode,
      onSelect: () => onPlanModeChange(!planMode),
    },
  ];
}

function optionItems(props: ComposerToolbarProps): MenuItem[] {
  const snippets: MenuItem[] = props.hasSnippets
    ? [
        {
          id: 'snippet',
          label: 'Insert snippet',
          icon: 'text-quote',
          hint: '⌘;',
          onSelect: props.onInsertSnippet,
        },
      ]
    : [];
  return [
    {
      id: 'attach',
      label: 'Add attachment',
      icon: 'paperclip',
      hint: '⌘U',
      onSelect: props.onAttach,
    },
    ...snippets,
    ...planItems(props),
  ];
}

function fastItems(props: ComposerToolbarProps): MenuItem[] {
  if (!AGENT_FEATURES[props.agent].fast) return [];
  return [
    {
      id: 'fast',
      label: 'Fast mode',
      icon: 'zap',
      hint: '⌘⇧E',
      checked: props.fast,
      onSelect: () => props.onFastChange(!props.fast),
    },
  ];
}

function isCurrent(props: ComposerToolbarProps, choice: ModelChoice) {
  return choice.agent === props.agent && choice.id === props.model;
}

const MODEL_SEARCH = { label: 'Search models', empty: 'No matching models' };

function modelSearchText(choice: ModelChoice): string {
  return `${choice.label} ${choice.id} ${AGENT_LABELS[choice.agent]}`;
}

function modelItems(props: ComposerToolbarProps): MenuItem[] {
  const loadout = props.loadout.map((entry, index) => ({
    id: `loadout:${entry.agent}:${entry.id}`,
    label: entry.label,
    hint: `⌃⌘${index + 1}`,
    section: 'Loadout',
    searchText: modelSearchText(entry),
    checked: isCurrent(props, entry),
    onSelect: () => props.onModelChange(entry),
  }));
  const all = props.models.map((entry) => ({
    id: `${entry.agent}:${entry.id}`,
    label: entry.label,
    section: AGENT_LABELS[entry.agent],
    searchText: modelSearchText(entry),
    checked: isCurrent(props, entry) && !loadout.length,
    onSelect: () => props.onModelChange(entry),
  }));
  return [...loadout, ...all];
}

export function ComposerToolbar(props: ComposerToolbarProps) {
  const modelLabel =
    props.models.find((entry) => isCurrent(props, entry))?.label ?? props.model;
  const showStop = props.running && !props.canSend;
  const hint = sendHint(props);
  const efforts = effortLevels(props.agent, props.models, props.model);
  const effort = supportedEffort(
    props.agent,
    props.models,
    props.model,
    props.effort,
  );
  return (
    <div className="@container flex items-end gap-1 px-2 pb-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
        <Menu
          label="Composer options"
          side="top"
          items={[
            ...optionItems(props),
            ...fastItems(props),
            ...(props.extraItems ?? []),
          ]}
          trigger={({ toggle }) => (
            <IconButton
              icon="plus"
              label="More options"
              size="sm"
              onClick={toggle}
            />
          )}
        />
        {props.controls ?? (
          <IconButton
            icon="paperclip"
            label="Add attachment"
            title="Add attachment (⌘U)"
            size="sm"
            onClick={props.onAttach}
          />
        )}
        {props.contextPicker}
        <Menu
          label="Model"
          side="top"
          search={MODEL_SEARCH}
          items={modelItems(props)}
          trigger={({ toggle }) => (
            <button
              type="button"
              aria-label="Model"
              className={cn(CHIP, 'font-medium text-fg-2')}
              onClick={toggle}
            >
              <Icon name={AGENT_ICONS[props.agent]} size={13} />
              {modelLabel}
              <Icon name="chevron-down" size={12} className="text-fg-4" />
            </button>
          )}
        />
        {efforts.length ? (
          <Menu
            label="Effort"
            side="top"
            items={efforts.map((level) => ({
              id: level,
              label: level,
              checked: level === effort,
              onSelect: () => props.onEffortChange(level),
            }))}
            trigger={({ toggle }) => (
              <button
                type="button"
                aria-label="Effort"
                title="Effort (⌘⇧/ cycles)"
                className={CHIP}
                onClick={toggle}
              >
                <Icon name="brain" size={13} />
                {effort}
              </button>
            )}
          />
        ) : null}
        {props.accountPicker}
        {AGENT_FEATURES[props.agent].fast ? (
          <button
            type="button"
            aria-label="Fast mode"
            aria-pressed={props.fast}
            title="Fast mode (⌘⇧E)"
            className={cn(
              CHIP,
              props.fast &&
                'bg-warning-subtle text-warning-text hover:text-warning-text',
            )}
            onClick={() => props.onFastChange(!props.fast)}
          >
            <Icon name="zap" size={13} />
            {props.fast ? 'Fast' : null}
          </button>
        ) : null}
        {props.planMode ? (
          <button
            type="button"
            className="flex h-6 cursor-pointer items-center gap-1 rounded-sm border-0 bg-accent-subtle px-2 text-xs font-medium text-accent-text"
            onClick={() => props.onPlanModeChange?.(false)}
          >
            <Icon name="list-checks" size={12} />
            Plan mode
          </button>
        ) : null}
      </div>
      <div className="flex flex-none items-center gap-1">
        {props.usage ? (
          <ContextMeter
            context={props.usage.context}
            limits={props.usage.limits}
          />
        ) : null}
        {hint ? (
          <span className="mr-1 hidden text-2xs text-fg-4 @xl:inline">
            {hint}
          </span>
        ) : null}
        {props.dictation}
        {props.running && props.onStop ? (
          <button
            type="button"
            aria-label="Stop agent"
            title="Stop (⌘⇧⌫)"
            className={cn(
              'flex size-7 cursor-pointer items-center justify-center rounded-full border-0',
              showStop ? 'bg-fg-1 text-app' : 'bg-active text-fg-2',
            )}
            onClick={props.onStop}
          >
            <Icon name="square" size={11} className="fill-current" />
          </button>
        ) : null}
        {showStop ? null : (
          <button
            type="button"
            aria-label="Send"
            title={hint ?? undefined}
            disabled={!props.canSend}
            className="flex size-7 cursor-pointer items-center justify-center rounded-full border-0 bg-accent text-fg-on-accent disabled:cursor-default disabled:bg-active disabled:text-fg-4"
            onClick={props.onSend}
          >
            <Icon name="arrow-up" size={15} />
          </button>
        )}
      </div>
    </div>
  );
}
