import { useCallback, useRef, useState } from 'react';
import { Icon, IconButton, Tabs, type IconName } from '../../design-system';
import {
  loadoutChoices,
  modelChoices,
  NO_REPOSITORY,
} from '../../shared/format';
import type { AppState, SendOptions } from '../../shared/model';
import { pickerRepos } from '../../shared/workspaces';
import {
  createWorkspaces,
  NEW_WORKSPACE_DRAFT_KEY,
  openAsk,
  startAsk,
} from '../actions';
import { api } from '../bridge';
import { ClaudeAccountMenu } from '../chat/ClaudeAccountPicker';
import { Composer } from '../chat/Composer';
import {
  createFromLabel,
  CreateFromPicker,
  issuePrompt,
  useCreateFromShortcut,
  workspaceSource,
  type CreateFrom,
} from '../CreateFromPicker';
import { useModelChoice } from '../hooks';
import { RepoPicker } from '../RepoPicker';
import { useDismiss, type MenuItem } from '../ui/Menu';
import { toast } from '../ui/toast';
import type { MissionRoute } from '../ui-store';
import { TeamPicker } from './teams/TeamPicker';
import { usePickedTeam } from './teams/use-picked-team';

type StartMode = 'build' | 'ask';

const MODES: { id: StartMode; label: string }[] = [
  { id: 'build', label: 'Build' },
  { id: 'ask', label: 'Ask' },
];
const PLACEHOLDERS: Record<StartMode, string> = {
  build: 'Describe a change or a bug, or paste an error',
  ask: 'Ask anything about the code. Nothing will change.',
};
const SOURCE_ICONS: Record<CreateFrom['kind'], IconName> = {
  base: 'git-branch-plus',
  branch: 'git-branch',
  pr: 'git-pull-request',
  issue: 'circle-dot',
};

const NO_REPOSITORY_CHOSEN = 'Choose a repository first';
const ONE_REPOSITORY_FOR_SOURCE =
  'Choose one repository to start from its branch, pull request or issue';
const ONE_REPOSITORY_ALONE = 'A mission that works alone needs one repository';
const NEW_BRANCH_ALONE =
  'A mission that works alone cannot start from an existing branch or pull request';
const PLAN_ACROSS_REPOS = 'Several repositories start with a plan';
const ALONE_WITHOUT_PLAN = 'A mission that works alone starts without a plan';
const STARTED_ALONE = 'Added. It opens a draft pull request when it is done.';

function Chip({
  icon,
  label,
  removeLabel,
  onRemove,
}: {
  icon: IconName;
  label: string;
  removeLabel: string;
  onRemove(): void;
}) {
  return (
    <span className="inline-flex h-7 min-w-0 items-center gap-1.5 rounded-sm bg-active pl-2 text-xs text-fg-1">
      <Icon name={icon} size={13} className="flex-none text-fg-3" />
      <span className="max-w-64 truncate" title={label}>
        {label}
      </span>
      <IconButton icon="x" label={removeLabel} size="sm" onClick={onRemove} />
    </span>
  );
}

function firstRepoIds(state: AppState, asked: string[] | undefined): string[] {
  if (asked?.length) return asked;
  return pickerRepos(state)
    .slice(0, 1)
    .map(({ repo }) => repo.id);
}

export function StartBox({
  state,
  start,
}: {
  state: AppState;
  start: Extract<MissionRoute, { kind: 'home' }>;
}) {
  const [mode, setMode] = useState<StartMode>(start.mode ?? 'build');
  const [chosenRepoIds, setRepoIds] = useState(() =>
    firstRepoIds(state, start.repoIds),
  );
  const [worksAlone, setWorksAlone] = useState(start.worksAlone ?? false);
  const [from, setFrom] = useState<CreateFrom | null>(null);
  const [picking, setPicking] = useState<'branches' | 'issues' | null>(null);
  const [planMode, setPlanMode] = useState(state.settings.defaultPlanMode);
  const [fast, setFast] = useState(false);
  const [starting, setStarting] = useState(false);
  const choice = useModelChoice(state);
  const { agent, model, effort, claudeAccount, account } = choice;
  const root = useRef<HTMLDivElement>(null);
  const closePicker = useCallback(() => setPicking(null), []);
  useDismiss(root, picking !== null, closePicker);

  const building = mode === 'build';
  const repoIds = state.repos
    .map((repo) => repo.id)
    .filter((id) => chosenRepoIds.includes(id));
  const team = usePickedTeam(state, repoIds, building, choice.show);
  const acrossRepos = repoIds.length > 1;
  const onlyRepoId = repoIds.length === 1 ? repoIds[0] : null;
  const plansFirst = building && !worksAlone && (planMode || acrossRepos);
  useCreateFromShortcut(building, () =>
    picking ? closePicker() : openPicker('branches'),
  );

  function openPicker(tab: 'branches' | 'issues') {
    if (onlyRepoId) setPicking(tab);
    else toast(ONE_REPOSITORY_FOR_SOURCE);
  }

  function changeRepos(next: string[]) {
    setRepoIds(next);
    setFrom(null);
    closePicker();
  }

  function changePlanMode(next: boolean) {
    if (acrossRepos) return toast(PLAN_ACROSS_REPOS);
    if (worksAlone) return toast(ALONE_WITHOUT_PLAN);
    setPlanMode(next);
  }

  function options(text: string): SendOptions {
    return {
      text,
      agent,
      model,
      effort,
      planMode: plansFirst,
      fast,
      claudeAccount,
    };
  }

  async function startAlone(prompt: string): Promise<boolean> {
    const source = workspaceSource(from);
    if (!onlyRepoId) {
      toast(ONE_REPOSITORY_ALONE);
      return false;
    }
    if (source.kind === 'branch' || source.kind === 'pr') {
      toast(NEW_BRANCH_ALONE);
      return false;
    }
    await api.queueUnattended({
      repoId: onlyRepoId,
      prompt,
      goal: false,
      source: 'new-workspace',
      options: { agent, model, effort, fast, claudeAccount },
      baseBranch: source.kind === 'new' ? source.baseBranch : null,
      team: team.sentId,
    });
    setWorksAlone(false);
    setFrom(null);
    toast(STARTED_ALONE, 'success');
    return true;
  }

  async function build(text: string): Promise<boolean> {
    if (!repoIds.length) {
      toast(NO_REPOSITORY_CHOSEN);
      return false;
    }
    const prompt =
      from?.kind === 'issue' ? issuePrompt(from.issue, text) : text;
    if (worksAlone) return startAlone(prompt);
    return createWorkspaces(
      repoIds,
      prompt ? options(prompt) : null,
      onlyRepoId ? workspaceSource(from) : undefined,
      false,
      team.sentId,
    );
  }

  async function send(text: string): Promise<boolean> {
    setStarting(true);
    try {
      return building
        ? await build(text)
        : await startAsk(repoIds, options(text), (ask) => openAsk(ask.id));
    } finally {
      setStarting(false);
    }
  }

  const buildItems: MenuItem[] = [
    {
      id: 'source',
      label: 'From a branch or pull request',
      icon: 'git-branch',
      hint: '⌘I',
      section: 'Start',
      onSelect: () => openPicker('branches'),
    },
    {
      id: 'issue',
      label: 'From an issue',
      icon: 'circle-dot',
      section: 'Start',
      onSelect: () => openPicker('issues'),
    },
    {
      id: 'alone',
      label: 'Work without asking me',
      icon: 'moon',
      section: 'Start',
      checked: worksAlone,
      onSelect: () => setWorksAlone((alone) => !alone),
    },
  ];

  return (
    <div ref={root} className="relative">
      <Composer
        draftKey={NEW_WORKSPACE_DRAFT_KEY}
        agent={agent}
        models={modelChoices(state, agent, account)}
        loadout={loadoutChoices(state, agent, account)}
        snippets={state.settings.snippets}
        model={model}
        effort={effort}
        fast={fast}
        planMode={plansFirst}
        running={starting}
        workspaceId={null}
        repoId={repoIds[0] ?? null}
        placeholder={PLACEHOLDERS[mode]}
        sendReady={building && from !== null && from.kind !== 'base'}
        autoFocus
        extraItems={building ? buildItems : []}
        controls={
          <>
            <Tabs
              variant="pill"
              tabs={MODES}
              value={mode}
              onChange={(id) => {
                setMode(id as StartMode);
                closePicker();
              }}
            />
            <RepoPicker
              state={state}
              selected={repoIds}
              emptyLabel={building ? undefined : NO_REPOSITORY}
              onChange={changeRepos}
            />
            {building ? (
              <TeamPicker
                state={state}
                repoIds={repoIds}
                team={team.teamId}
                onChange={team.pick}
              />
            ) : null}
            {building && from ? (
              <Chip
                icon={SOURCE_ICONS[from.kind]}
                label={createFromLabel(from)}
                removeLabel="Start from the default branch"
                onRemove={() => setFrom(null)}
              />
            ) : null}
            {building && worksAlone ? (
              <Chip
                icon="moon"
                label="Works alone"
                removeLabel="Let it ask me again"
                onRemove={() => setWorksAlone(false)}
              />
            ) : null}
          </>
        }
        accountPicker={
          <ClaudeAccountMenu
            agent={agent}
            claudeAccount={claudeAccount}
            settings={state.settings}
            onChange={choice.chooseAccount}
          />
        }
        onModelChange={choice.choose}
        onEffortChange={choice.setEffort}
        onFastChange={setFast}
        onPlanModeChange={building ? changePlanMode : undefined}
        onSend={send}
      />
      {picking && onlyRepoId ? (
        <div className="absolute inset-x-0 top-full z-40 mt-2">
          <CreateFromPicker
            key={picking}
            repoId={onlyRepoId}
            initialTab={picking}
            offersNewBranch
            onClose={closePicker}
            onSelect={(source) => {
              setFrom(source);
              closePicker();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
