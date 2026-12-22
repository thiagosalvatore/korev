import {
  router,
  Stack,
  useFocusEffect,
  useLocalSearchParams,
} from 'expo-router';
import {
  GitBranch,
  GitPullRequest,
  ListChecks,
  ShieldCheck,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Alert, Linking, StyleSheet, Text } from 'react-native';
import {
  hasWorktree,
  MERGE_STEPS,
  nextPrStep,
  PR_BADGE_LABELS,
  PR_STEPS,
  prBadge,
  primaryPr,
  type AppState,
  type ChatSession,
  type PrStatus,
  type PrStep,
  type ScriptKind,
  type Workspace,
  type WorkspaceRuntime,
} from '../../../../korev-desktop/src/shared/model';
import { hasChecks } from '../../../../korev-desktop/src/shared/remote-state';
import type { SFSymbol } from 'sf-symbols-typescript';
import {
  crossRepoLead,
  groupRepoName,
  laneRepos,
  reasonNeedsYou,
  waitsForLane,
  workspaceLabel,
} from '../../../../korev-desktop/src/shared/workspaces';
import {
  findMission,
  missions,
  type Mission,
} from '../../../../korev-desktop/src/shared/missions';
import { attempt } from '../../attempt';
import { checkRunsLabel, countRuns } from '../../checkRuns';
import { Chat } from '../../chat/Chat';
import {
  Capsule,
  ChatAccessory,
  type ChatMenuEntry,
} from '../../chat/ChatHeader';
import { prCapsuleLabel } from '../../chat/chatStatus';
import { RunDecisions } from '../../chat/RunDecisions';
import { useAppState, useMarkRead, usePendingAction } from '../../hooks';
import { useMergeMissionButton } from '../../MergeMissionButton';
import { FolderCapsule, useMoveMissionItems } from '../../MissionFolder';
import { PausedCard, usePauseItems } from '../../MissionPause';
import { useArchive } from '../../MissionRow';
import { needsElsewhere } from '../../missionTasks';
import { Loading } from '../../Offline';
import { useConnection } from '../../korev';
import {
  startFromAskProbe,
  useMacAnswers,
  useNewerMac,
  workspaceEditsProbe,
} from '../../newerMac';
import {
  ACTION_STEPS,
  FLOATING_STEPS,
  hasChanges,
  PROMPT_STEPS,
  runStep,
  stepLabel,
} from '../../prActions';
import { TYPE, useTheme, type Theme } from '../../theme';
import { Button } from '../../ui';
import { WorktreePending } from '../../WorktreePending';

const NEEDS_YOU = 'Needs you';
const CAPSULE_ICON_SIZE = 13;

const STEP_ICONS: Partial<Record<PrStep, SFSymbol>> = {
  create: 'arrow.triangle.pull',
  'fix-errors': 'wrench.and.screwdriver',
  'resolve-conflicts': 'arrow.triangle.branch',
  merge: 'arrow.triangle.merge',
  'merge-partial-stack': 'arrow.triangle.merge',
  'merge-stack': 'arrow.triangle.merge',
};

function waitingSessionIds(state: AppState): ReadonlySet<string> {
  return new Set(state.waitingSessions ?? []);
}

function defaultSession(state: AppState, workspace: Workspace) {
  const waiting = waitingSessionIds(state);
  return (
    workspace.sessions.find((entry) => waiting.has(entry.id)) ??
    workspace.sessions.at(-1)
  );
}

function workspaceTitle(state: AppState, workspace: Workspace): string {
  const repo = groupRepoName(state, workspace);
  const label = workspaceLabel(workspace);
  return repo ? `${repo} · ${label}` : label;
}

function waitingHint(state: AppState, workspace: Workspace) {
  const lead = waitsForLane(state, workspace)
    ? crossRepoLead(state, workspace)
    : null;
  if (!lead) return undefined;
  return `This workspace's agent starts when you approve the plan in ${groupRepoName(state, lead)}.`;
}

function sessionSubtitle(
  state: AppState,
  sessionId: string,
): string | undefined {
  if (state.runningSessions.includes(sessionId)) return 'Working';
  if (waitingSessionIds(state).has(sessionId)) return NEEDS_YOU;
  return undefined;
}

function unansweredLabel(count: number): string | undefined {
  if (!count) return undefined;
  return count === 1 ? '1 unanswered' : `${count} unanswered`;
}

function useWorkspaceActions(
  state: AppState,
  mission: Mission,
  workspace: Workspace,
  runtime: WorkspaceRuntime | undefined,
  session: ChatSession | undefined,
  onSelect: (sessionId: string) => void,
) {
  const { api } = useConnection();
  const newerMac = useNewerMac();
  const canEdit = useMacAnswers(workspaceEditsProbe);
  const canOpenAsWorkspace = useMacAnswers(startFromAskProbe);
  const archiveMission = useArchive(state, mission);
  const pauseItems = usePauseItems(state, mission);
  const moveItems = useMoveMissionItems(state, mission);
  const mergeMissionButton = useMergeMissionButton(state, mission);
  const { pending, run } = usePendingAction();
  const [chosenUrl, setChosenUrl] = useState<string | null>(null);
  const prs = runtime?.prs ?? [];
  const pr = primaryPr(workspace, runtime, chosenUrl);
  const step = nextPrStep(pr);
  const busy = pending !== null;
  const partOfTeam =
    mission.workspaces.filter(({ archivedAt }) => !archivedAt).length > 1;
  const canRunStep = !PROMPT_STEPS.has(step) || Boolean(session);

  const runPrStep = (prStep: PrStep) =>
    void run(prStep, () =>
      runStep(api, prStep, workspace, pr, session?.id ?? ''),
    );

  const explain = () =>
    void run('explain', () =>
      attempt('Korev could not explain the changes', async () => {
        const started = await api.startExplainer({
          kind: 'workspace',
          workspaceId: workspace.id,
        });
        if (started.ok) onSelect(started.value.sessionId);
        return started;
      }),
    );

  const newChat = () =>
    void run('new-chat', () =>
      attempt('Korev could not start a chat', async () => {
        const created = await api.newSession(
          workspace.id,
          state.settings.defaultAgent,
        );
        onSelect(created.id);
      }),
    );

  const confirmCloseChat = (chat: ChatSession) =>
    Alert.alert(
      `Close ${chat.title}?`,
      'Korev removes the chat and its messages.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Close',
          style: 'destructive',
          onPress: () =>
            void run('close-chat', () =>
              attempt('Korev could not close the chat', () =>
                api.closeSession(workspace.id, chat.id),
              ),
            ),
        },
      ],
    );

  const openAsWorkspace = (number: number) =>
    void run('open-as-workspace', () =>
      attempt('Korev could not open the pull request', async () => {
        const opened = await api.openPrAsWorkspace(workspace.id, number);
        if (opened.ok)
          router.replace({
            pathname: '/workspace/[id]',
            params: { id: opened.value.id },
          });
        return opened;
      }),
    );

  const openChanges = () =>
    router.push({
      pathname: '/changes/[id]',
      params: { id: workspace.id, sessionId: session?.id },
    });

  const review = () =>
    void run('review', () =>
      attempt('Korev could not start the review', async () => {
        const started = await api.startReview(workspace.id);
        if (started.ok) onSelect(started.value);
        return started;
      }),
    );

  const openChecks = () =>
    router.push({
      pathname: '/checks/[id]',
      params: { id: workspace.id, pr: pr?.url ?? '' },
    });

  const chats: ChatMenuEntry = {
    label: 'Chats',
    icon: 'bubble.left.and.bubble.right',
    items: [
      ...workspace.sessions.map((entry) => ({
        label: entry.title,
        subtitle: sessionSubtitle(state, entry.id),
        isOn: entry.id === session?.id,
        onPress: () => onSelect(entry.id),
      })),
      {
        label: 'New chat',
        icon: 'plus.bubble',
        disabled: busy,
        onPress: newChat,
      } satisfies ChatMenuEntry,
      ...(session && workspace.sessions.length > 1
        ? [
            {
              label: 'Close this chat',
              icon: 'xmark.circle' as const,
              destructive: true,
              disabled: busy,
              onPress: () => confirmCloseChat(session),
            },
          ]
        : []),
    ],
  };

  const prItems: ChatMenuEntry[] = [
    ...(ACTION_STEPS.has(step) && step !== 'archive'
      ? [
          {
            label: stepLabel(step, pr),
            icon: STEP_ICONS[step],
            disabled: busy || !canRunStep,
            onPress: () => runPrStep(step),
          },
        ]
      : []),
    ...(pr && hasChecks(pr)
      ? [{ label: 'Checks', icon: 'checklist' as const, onPress: openChecks }]
      : []),
    ...(pr
      ? [
          {
            label: 'Review comments',
            icon: 'bubble.left.and.text.bubble.right' as const,
            subtitle: unansweredLabel(pr.unansweredThreads.length),
            onPress: () =>
              router.push({
                pathname: '/threads/[id]',
                params: { id: workspace.id, pr: pr.url },
              }),
          },
        ]
      : []),
    ...(pr && canOpenAsWorkspace && pr.headRefName !== workspace.branch
      ? [
          {
            label: 'Open as workspace',
            icon: 'rectangle.portrait.and.arrow.right' as const,
            subtitle: pr.headRefName,
            disabled: busy,
            onPress: () => openAsWorkspace(pr.number),
          },
        ]
      : []),
    ...(pr
      ? [
          {
            label: 'Open on GitHub',
            icon: 'arrow.up.right.square' as const,
            onPress: () => void Linking.openURL(pr.url),
          },
        ]
      : []),
  ];

  const prChoices: ChatMenuEntry[] =
    pr && prs.length > 1
      ? [
          {
            label: 'Pull requests',
            icon: 'arrow.triangle.pull',
            items: prs.map((entry) => ({
              label: `#${entry.number} ${entry.title}`,
              subtitle: PR_BADGE_LABELS[prBadge(entry)],
              isOn: entry.url === pr.url,
              onPress: () => setChosenUrl(entry.url),
            })),
          },
        ]
      : [];

  const scripts = state.repos.find(
    (repo) => repo.id === workspace.repoId,
  )?.scripts;
  const openScript = (kind: ScriptKind) =>
    router.push({
      pathname: '/scripts/[id]',
      params: { id: workspace.id, kind },
    });
  const scriptItems: ChatMenuEntry[] = newerMac
    ? [
        ...(scripts?.setup
          ? [
              {
                label: 'Setup',
                icon: 'hammer' as const,
                onPress: () => openScript('setup'),
              },
            ]
          : []),
        ...(scripts?.run.length
          ? [
              {
                label: 'Run',
                icon: 'play.rectangle' as const,
                subtitle: state.runningTerminals.includes(`${workspace.id}:run`)
                  ? 'Running'
                  : undefined,
                onPress: () => openScript('run'),
              },
            ]
          : []),
      ]
    : [];

  const workspaceItems: ChatMenuEntry[] = canEdit
    ? [
        {
          label: 'Rename',
          icon: 'pencil',
          onPress: () =>
            router.push({
              pathname: '/rename/[id]',
              params: { id: workspace.id },
            }),
        },
        {
          label: 'Target branch',
          icon: 'arrow.triangle.branch',
          subtitle: workspace.baseBranch,
          onPress: () =>
            router.push({
              pathname: '/branch/[id]',
              params: { id: workspace.id },
            }),
        },
      ]
    : [];

  const menu: ChatMenuEntry[] = [
    chats,
    ...(hasChanges(runtime)
      ? [
          {
            label: 'Changes',
            icon: 'plus.forwardslash.minus' as const,
            onPress: openChanges,
          },
          {
            label: 'Explain changes',
            icon: 'book' as const,
            disabled: busy,
            onPress: explain,
          },
          {
            label: 'Review changes',
            icon: 'text.magnifyingglass' as const,
            disabled: busy,
            onPress: review,
          },
        ]
      : []),
    { label: 'Pull request', inline: true, items: [...prItems, ...prChoices] },
    ...(scriptItems.length
      ? [{ label: 'Scripts', inline: true, items: scriptItems }]
      : []),
    ...(workspaceItems.length
      ? [{ label: 'Workspace', inline: true, items: workspaceItems }]
      : []),
    {
      label: '',
      inline: true,
      items: [
        ...pauseItems,
        ...moveItems,
        ...(archiveMission && partOfTeam
          ? [
              {
                label: 'Archive mission',
                icon: 'archivebox' as const,
                destructive: true,
                disabled: busy,
                onPress: () => void run('archive-mission', archiveMission),
              },
            ]
          : []),
        {
          label: partOfTeam
            ? 'Archive only this workspace'
            : PR_STEPS.archive.label,
          icon: 'archivebox',
          destructive: step !== 'archive',
          disabled: busy,
          onPress: () => runPrStep('archive'),
        },
      ],
    },
  ];

  const planButton =
    workspace.plan?.approvedAt === null ? (
      <Button
        large
        label="Review the plan"
        onPress={() =>
          router.push({ pathname: '/plan/[id]', params: { id: workspace.id } })
        }
      />
    ) : null;
  const mustFixFirst = FLOATING_STEPS.has(step) && !MERGE_STEPS.has(step);
  const stepAction = FLOATING_STEPS.has(step) ? (
    <Button
      label={stepLabel(step, pr)}
      variant={PR_STEPS[step].tone}
      pending={pending === step}
      disabled={busy || !canRunStep}
      large
      onPress={() => runPrStep(step)}
    />
  ) : null;
  const nextAction = mustFixFirst
    ? stepAction
    : (mergeMissionButton ?? stepAction);

  return {
    pr,
    menu,
    floatingAction:
      planButton ?? (mission.status === 'paused' ? null : nextAction),
    openChecks,
    openChanges,
  };
}

function TasksCapsule({
  mission,
  workspaceId,
}: {
  mission: Mission;
  workspaceId: string;
}) {
  const theme = useTheme();
  const count = mission.tasks.length;
  if (!count) return null;
  const tone = needsElsewhere(mission, workspaceId)
    ? theme.warningText
    : undefined;
  return (
    <Capsule
      icon={<ListChecks size={CAPSULE_ICON_SIZE} color={tone ?? theme.fg3} />}
      label={count === 1 ? '1 task' : `${count} tasks`}
      tone={tone}
      accessibilityLabel={
        tone ? 'Show the tasks. Another one needs you' : 'Show the tasks'
      }
      onPress={() =>
        router.push({ pathname: '/mission/[id]', params: { id: workspaceId } })
      }
    />
  );
}

function WorkspaceAccessory({
  state,
  mission,
  workspace,
  runtime,
  pr,
  onOpenChecks,
  onOpenChanges,
}: {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
  runtime: WorkspaceRuntime | undefined;
  pr: PrStatus | null;
  onOpenChecks: () => void;
  onOpenChanges: () => void;
}) {
  const theme = useTheme();
  const styles = makeStyles(theme);
  const step = pr && nextPrStep(pr);
  const withChecks = pr !== null && hasChecks(pr);
  const checkRuns = workspace.checkRuns ?? [];
  const checkRunsTone = countRuns(checkRuns, 'failed')
    ? theme.dangerText
    : undefined;
  const stats = runtime?.stats;
  const diffStat =
    stats && (stats.additions || stats.deletions)
      ? ` · +${stats.additions} −${stats.deletions}`
      : '';
  const tone =
    step === 'fix-errors' || step === 'resolve-conflicts'
      ? theme.dangerText
      : undefined;
  return (
    <ChatAccessory
      footer={
        runtime?.message ? (
          <Text style={styles.message}>{runtime.message}</Text>
        ) : null
      }
    >
      <TasksCapsule mission={mission} workspaceId={workspace.id} />
      <FolderCapsule state={state} mission={mission} />
      <Capsule
        icon={<GitBranch size={CAPSULE_ICON_SIZE} color={theme.fg3} />}
        label={`${workspace.branch} → ${workspace.baseBranch}${diffStat}`}
        accessibilityLabel={diffStat ? 'Show the changes' : undefined}
        onPress={diffStat ? onOpenChanges : undefined}
      />
      <Capsule
        icon={
          <GitPullRequest size={CAPSULE_ICON_SIZE} color={tone ?? theme.fg3} />
        }
        label={prCapsuleLabel(pr)}
        tone={tone}
        accessibilityLabel={withChecks ? 'Show the checks' : undefined}
        onPress={withChecks ? onOpenChecks : undefined}
      />
      {checkRuns.length ? (
        <Capsule
          icon={
            <ShieldCheck
              size={CAPSULE_ICON_SIZE}
              color={checkRunsTone ?? theme.fg3}
            />
          }
          label={checkRunsLabel(checkRuns)}
          tone={checkRunsTone}
          onPress={onOpenChecks}
        />
      ) : null}
    </ChatAccessory>
  );
}

function WorkspaceChat({
  state,
  mission,
  workspace,
  runtime,
  session,
  onSelect,
}: {
  state: AppState;
  mission: Mission;
  workspace: Workspace;
  runtime: WorkspaceRuntime | undefined;
  session: ChatSession | undefined;
  onSelect: (sessionId: string) => void;
}) {
  const styles = makeStyles(useTheme());
  const { pr, menu, floatingAction, openChecks, openChanges } =
    useWorkspaceActions(state, mission, workspace, runtime, session, onSelect);
  const waiting = waitingSessionIds(state);
  const otherChatWaits = workspace.sessions.some(
    (entry) => entry.id !== session?.id && waiting.has(entry.id),
  );
  const coordinatedRun = state.runs?.findLast((run) =>
    workspace.sessions.some((entry) => entry.id === run.coordinatorSessionId),
  );
  const accessory = (
    <>
      <WorkspaceAccessory
        state={state}
        mission={mission}
        workspace={workspace}
        runtime={runtime}
        pr={pr}
        onOpenChecks={openChecks}
        onOpenChanges={openChanges}
      />
      {mission.pause ? <PausedCard mission={mission} /> : null}
      {coordinatedRun ? <RunDecisions run={coordinatedRun} /> : null}
    </>
  );

  if (!session)
    return (
      <>
        <Stack.Screen options={{ title: workspaceTitle(state, workspace) }} />
        {accessory}
        <Text style={styles.empty}>This workspace has no chats.</Text>
      </>
    );
  return (
    <Chat
      key={session.id}
      state={state}
      session={session}
      repoId={workspace.repoId}
      title={workspaceTitle(state, workspace)}
      subtitle={workspace.sessions.length > 1 ? session.title : undefined}
      pr={pr}
      menu={menu}
      menuBadge={otherChatWaits ? '1' : undefined}
      accessory={accessory}
      paused={mission.pause !== null}
      floatingAction={floatingAction}
      laneRepos={laneRepos(state, workspace)}
      emptyHint={waitingHint(state, workspace)}
      onHandoff={onSelect}
    />
  );
}

export default function WorkspaceScreen() {
  const { id, sessionId } = useLocalSearchParams<{
    id: string;
    sessionId?: string;
  }>();
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const [selectedId, setSelectedId] = useState(sessionId);
  const workspace = state?.workspaces.find((entry) => entry.id === id);
  const runtime = workspace && state?.runtime[workspace.id];
  const archiving = !!workspace?.archivedAt || runtime?.status === 'archiving';
  useFocusEffect(
    useCallback(() => {
      if (archiving) router.dismissTo('/');
    }, [archiving]),
  );

  useMarkRead(
    id,
    Boolean(runtime?.unread) || reasonNeedsYou(workspace?.workflow?.reason),
  );

  if (!state) return <Loading />;
  if (!workspace)
    return <Text style={styles.empty}>This workspace no longer exists.</Text>;
  if (runtime && !hasWorktree(runtime))
    return (
      <>
        <Stack.Screen options={{ title: workspaceTitle(state, workspace) }} />
        <WorktreePending workspace={workspace} runtime={runtime} />
      </>
    );
  const session =
    workspace.sessions.find((entry) => entry.id === selectedId) ??
    defaultSession(state, workspace);
  if (session && session.id !== selectedId) setSelectedId(session.id);

  const mission = findMission(missions(state), workspace.id);
  if (!mission) return null;

  return (
    <WorkspaceChat
      state={state}
      mission={mission}
      workspace={workspace}
      runtime={runtime}
      session={session}
      onSelect={setSelectedId}
    />
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
    message: {
      ...TYPE.footnote,
      paddingHorizontal: 16,
      color: theme.dangerText,
    },
  });
}
