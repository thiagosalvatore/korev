import { router } from 'expo-router';
import { useState } from 'react';
import { insertDictation } from '../../korev-desktop/src/shared/dictation';
import { formatAttachments } from '../../korev-desktop/src/shared/message';
import {
  AGENT_LABELS,
  type AppState,
  type SendOptions,
} from '../../korev-desktop/src/shared/model';
import { pickerRepos } from '../../korev-desktop/src/shared/workspaces';
import { attempt } from './attempt';
import { useAttachments } from './chat/pickAttachments';
import { useDictation } from './dictation';
import { succeeded } from './haptics';
import { useModelChoice, usePendingAction } from './hooks';
import { useConnection } from './korev';
import { ModelPicker } from './ModelPicker';
import { RepoPicker } from './RepoPicker';
import { Segments } from './Segments';
import { PlanToggle, TaskChip, TaskSheet } from './TaskSheet';
import { Button } from './ui';
import { MicButton } from './VoiceInput';

type StartMode = 'build' | 'ask';

const MODES: { id: StartMode; label: string }[] = [
  { id: 'build', label: 'Build' },
  { id: 'ask', label: 'Ask' },
];

function toggled(list: string[], id: string): string[] {
  return list.includes(id)
    ? list.filter((entry) => entry !== id)
    : [...list, id];
}

function firstRepos(state: AppState, repoId: string | undefined): string[] {
  if (repoId) return [repoId];
  return state.repos.length === 1 ? [state.repos[0].id] : [];
}

function askPlaceholder(hasRepo: boolean): string {
  return hasRepo
    ? 'Ask a question. The agent reads the code and changes nothing.'
    : 'Ask a question. Choose a repository if the agent must read code.';
}

export function StartForm({
  state,
  repoId,
}: {
  state: AppState;
  repoId: string | undefined;
}) {
  const { api } = useConnection();
  const [mode, setMode] = useState<StartMode>('build');
  const [chosenRepoIds, setRepoIds] = useState(() => firstRepos(state, repoId));
  const repoIds = chosenRepoIds.filter((id) =>
    state.repos.some((repo) => repo.id === id),
  );
  const [draft, setDraft] = useState('');
  const [chosenPlanMode, setPlanMode] = useState(
    state.settings.defaultPlanMode,
  );
  const starting = usePendingAction();
  const { agent, model, effort, choose } = useModelChoice(state.settings);
  const dictation = useDictation((spoken) =>
    setDraft(
      (current) => insertDictation(current, current.length, spoken).text,
    ),
  );
  const files = useAttachments(null);
  const asking = mode === 'ask';
  const acrossRepos = repoIds.length > 1;
  const planMode = !asking && (chosenPlanMode || acrossRepos);
  const task: SendOptions = {
    text: draft.trim() + formatAttachments(files.attachments),
    agent,
    model,
    effort,
    planMode,
    fast: false,
  };

  const build = () =>
    attempt('Korev could not start the mission', async () => {
      const created = await api.createWorkspaces(
        repoIds,
        task.text ? task : null,
      );
      if (created.ok && created.value[0])
        router.replace({
          pathname: '/workspace/[id]',
          params: { id: created.value[0].id },
        });
      return created;
    }).then(succeeded);

  async function ask() {
    let askChatId: string | undefined;
    await attempt('Korev could not ask the question', async () => {
      const created = await api.createAskChat(repoIds);
      askChatId = created.id;
      return api.send(created.session.id, {
        ...task,
        model: model || created.session.model,
      });
    });
    if (askChatId)
      router.replace({ pathname: '/ask/[id]', params: { id: askChatId } });
  }

  const needsText = asking || acrossRepos;
  const complete =
    (asking || repoIds.length > 0) && (!needsText || Boolean(task.text));
  const buildLabel = task.text ? 'Start' : 'Create';
  return (
    <TaskSheet
      picker={
        <>
          <Segments options={MODES} selected={mode} onSelect={setMode} />
          <RepoPicker
            repos={pickerRepos(state)}
            selected={repoIds}
            multiple
            onToggle={(id) => setRepoIds(toggled(repoIds, id))}
          />
        </>
      }
      text={draft}
      placeholder={
        asking
          ? askPlaceholder(repoIds.length > 0)
          : `Describe a task for ${AGENT_LABELS[agent]}, or paste an error`
      }
      planMode={planMode}
      dictation={dictation}
      onChangeText={setDraft}
      files={files}
      options={
        <>
          <TaskChip>
            <ModelPicker
              state={state}
              agent={agent}
              model={model}
              onChange={choose}
            />
          </TaskChip>
          {asking ? null : (
            <PlanToggle
              on={planMode}
              onChange={acrossRepos ? undefined : setPlanMode}
            />
          )}
        </>
      }
      mic={<MicButton status={state.dictation} dictation={dictation} />}
      action={
        <Button
          large
          label={asking ? 'Ask' : buildLabel}
          pending={starting.pending !== null}
          disabled={
            !complete || dictation.phase !== 'idle' || files.uploading > 0
          }
          onPress={() => void starting.run('start', asking ? ask : build)}
        />
      }
    />
  );
}
