import { router } from 'expo-router';
import {
  ChevronDown,
  ChevronRight,
  Folder,
  Link,
  Plus,
} from 'lucide-react-native';
import { Fragment, useState, type ReactNode } from 'react';
import {
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import type {
  AppState,
  Repo,
  RepoFolder,
  Workspace,
  WorkspaceFolder,
  WorkspaceRuntime,
} from '../../../../../korev-desktop/src/shared/model';
import {
  activeWorkspaces,
  crossRepoLeads,
  folderRuns,
  isAcrossRepos,
  repoSections,
  sidebarEntries,
  waitsForLane,
  workspaceLabel,
} from '../../../../../korev-desktop/src/shared/workspaces';
import { lifted } from '../../../haptics';
import { useAppState, useReconnect } from '../../../hooks';
import { useConnection } from '../../../korev';
import { ListRow, ROW_ICON_SIZE } from '../../../ListRow';
import { startFromAskProbe, useMacAnswers } from '../../../newerMac';
import { Loading } from '../../../Offline';
import { openNewWorkspace } from '../../../navigation';
import { RepoAvatar } from '../../../RepoAvatar';
import { ReorderList } from '../../../ReorderList';
import { MONO_FONT, TYPE, useTheme, type Theme } from '../../../theme';
import { CHROME_FONT_SCALE, MIN_TOUCH_TARGET, touchSlop } from '../../../ui';
import {
  ARCHIVE_ACTION,
  StatusIcon,
  SwipeToArchive,
  useArchive,
} from '../../../WorkspaceStatus';
import { folderMenu, moveToFolder } from '../../../workspaceFolders';

const REPO_ADD_ICON_SIZE = ROW_ICON_SIZE + 2;
const ACROSS_REPOS = 'across-repos';
const MOVE_ACTION = 'move';
const MENU_ACTION = 'menu';

type Styles = ReturnType<typeof makeStyles>;

function toggled(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

interface GroupMember {
  repo: string;
  waitsOn: string | null;
}

function memberDetail(workspace: Workspace, member: GroupMember): string {
  return member.waitsOn
    ? `Waits for the plan in ${member.waitsOn}`
    : workspace.branch;
}

function WorkspaceRow({
  workspace,
  runtime,
  member,
  onMove,
  styles,
}: {
  workspace: Workspace;
  runtime: WorkspaceRuntime | undefined;
  member?: GroupMember;
  onMove?: () => void;
  styles: Styles;
}) {
  const stats = runtime?.stats;
  const notice = runtime?.message ?? runtime?.setupError;
  const hasStats = stats && (stats.additions > 0 || stats.deletions > 0);
  const archive = useArchive(workspace);
  return (
    <SwipeToArchive archive={archive}>
      <ListRow
        accessibilityLabel={
          member
            ? `Workspace ${workspaceLabel(workspace)} in ${member.repo}`
            : `Workspace ${workspaceLabel(workspace)}`
        }
        accessibilityActions={[
          { name: ARCHIVE_ACTION, label: 'Archive' },
          ...(onMove ? [{ name: MOVE_ACTION, label: 'Move to folder' }] : []),
        ]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === ARCHIVE_ACTION) void archive();
          if (nativeEvent.actionName === MOVE_ACTION) onMove?.();
        }}
        icon={
          runtime ? (
            <StatusIcon workspace={workspace} runtime={runtime} />
          ) : null
        }
        title={member ? member.repo : workspace.branch}
        highlighted={runtime?.unread || runtime?.status === 'waiting'}
        subtitle={
          <>
            {member
              ? memberDetail(workspace, member)
              : workspaceLabel(workspace)}
            {notice ? <Text style={styles.error}> · {notice}</Text> : null}
          </>
        }
        end={
          <>
            {hasStats ? (
              <Text
                maxFontSizeMultiplier={CHROME_FONT_SCALE}
                style={styles.stats}
              >
                <Text style={styles.additions}>+{stats.additions}</Text>{' '}
                <Text style={styles.deletions}>−{stats.deletions}</Text>
              </Text>
            ) : null}
            {runtime?.unread ? <View style={styles.dot} /> : null}
          </>
        }
        onPress={() =>
          router.push({
            pathname: '/workspace/[id]',
            params: { id: workspace.id },
          })
        }
        onLongPress={
          onMove
            ? () => {
                lifted();
                onMove();
              }
            : undefined
        }
      />
    </SwipeToArchive>
  );
}

function LinkedGroup({
  state,
  lead,
  members,
  styles,
}: {
  state: AppState;
  lead: Workspace;
  members: Workspace[];
  styles: Styles;
}) {
  const theme = useTheme();
  const repoOf = (workspace: Workspace) =>
    state.repos.find((repo) => repo.id === workspace.repoId);
  const repoName = (workspace: Workspace) => repoOf(workspace)?.name ?? '';
  return (
    <View accessibilityLabel={`Linked workspace ${workspaceLabel(lead)}`}>
      <View style={styles.linkedLabel}>
        <Link size={ROW_ICON_SIZE - 4} color={theme.fg3} />
        <Text
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
          style={styles.linkedName}
          numberOfLines={1}
        >
          {workspaceLabel(lead)}
        </Text>
        {members.map((workspace) => {
          const repo = repoOf(workspace);
          return repo ? <RepoAvatar key={workspace.id} repo={repo} /> : null;
        })}
      </View>
      <View style={styles.linkedMembers}>
        {members.map((workspace) => (
          <WorkspaceRow
            key={workspace.id}
            workspace={workspace}
            runtime={state.runtime[workspace.id]}
            member={{
              repo: repoName(workspace),
              waitsOn: waitsForLane(state, workspace) ? repoName(lead) : null,
            }}
            styles={styles}
          />
        ))}
      </View>
    </View>
  );
}

function Chevron({ collapsed }: { collapsed: boolean }) {
  const theme = useTheme();
  const Icon = collapsed ? ChevronRight : ChevronDown;
  return <Icon size={ROW_ICON_SIZE - 3} color={theme.fg4} />;
}

function AcrossRepos({
  state,
  groups,
  leads,
  collapsed,
  onToggle,
  styles,
}: {
  state: AppState;
  groups: Workspace[][];
  leads: Map<string, Workspace>;
  collapsed: boolean;
  onToggle: () => void;
  styles: Styles;
}) {
  if (!groups.length) return null;
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        style={styles.folderHeader}
        onPress={onToggle}
      >
        <Text
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
          style={styles.folderName}
        >
          Across repos
        </Text>
        <Chevron collapsed={collapsed} />
      </Pressable>
      {collapsed
        ? null
        : groups.map((members) => (
            <LinkedGroup
              key={members[0].groupId}
              state={state}
              lead={leads.get(members[0].groupId!)!}
              members={members}
              styles={styles}
            />
          ))}
    </View>
  );
}

function WorkspaceFolderGroup({
  folder,
  collapsed,
  onToggle,
  onMenu,
  children,
  styles,
}: {
  folder: WorkspaceFolder;
  collapsed: boolean;
  onToggle: () => void;
  onMenu?: () => void;
  children: ReactNode;
  styles: Styles;
}) {
  const theme = useTheme();
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Folder ${folder.name}`}
        accessibilityState={{ expanded: !collapsed }}
        accessibilityActions={
          onMenu ? [{ name: MENU_ACTION, label: 'More actions' }] : undefined
        }
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === MENU_ACTION) onMenu?.();
        }}
        style={styles.workspaceFolderHeader}
        onPress={onToggle}
        onLongPress={
          onMenu
            ? () => {
                lifted();
                onMenu();
              }
            : undefined
        }
      >
        <Folder size={ROW_ICON_SIZE - 3} color={theme.fg3} />
        <Text
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
          style={styles.workspaceFolderName}
          numberOfLines={1}
        >
          {folder.name}
        </Text>
        <Chevron collapsed={collapsed} />
      </Pressable>
      {collapsed ? null : <View style={styles.linkedMembers}>{children}</View>}
    </View>
  );
}

function RepoGroup({
  state,
  repo,
  workspaces,
  collapsed,
  collapsedFolders,
  canMove,
  onToggle,
  onToggleFolder,
  onReorder,
  styles,
}: {
  state: AppState;
  repo: Repo;
  workspaces: Workspace[];
  collapsed: boolean;
  collapsedFolders: ReadonlySet<string>;
  canMove: boolean;
  onToggle: () => void;
  onToggleFolder: (folderId: string) => void;
  onReorder: () => void;
  styles: Styles;
}) {
  const theme = useTheme();
  const { api } = useConnection();
  const rows = (members: Workspace[]) =>
    members.map((workspace) => (
      <WorkspaceRow
        key={workspace.id}
        workspace={workspace}
        runtime={state.runtime[workspace.id]}
        onMove={
          canMove ? () => void moveToFolder(api, state, workspace) : undefined
        }
        styles={styles}
      />
    ));
  return (
    <View style={styles.group}>
      <View style={styles.repoHeader}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: !collapsed }}
          style={styles.repoToggle}
          onPress={onToggle}
          onLongPress={onReorder}
        >
          <RepoAvatar repo={repo} />
          <Text
            maxFontSizeMultiplier={CHROME_FONT_SCALE}
            style={styles.repoName}
            numberOfLines={1}
          >
            {repo.name}
          </Text>
          <Chevron collapsed={collapsed} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`New workspace in ${repo.name}`}
          hitSlop={touchSlop(REPO_ADD_ICON_SIZE)}
          onPress={() => openNewWorkspace(repo.id)}
        >
          <Plus size={REPO_ADD_ICON_SIZE} color={theme.fg3} />
        </Pressable>
      </View>
      {collapsed
        ? null
        : folderRuns(workspaces).map((run) => {
            const folder = state.workspaceFolders.find(
              (entry) => entry.id === run.folderId,
            );
            return folder ? (
              <WorkspaceFolderGroup
                key={folder.id}
                folder={folder}
                collapsed={collapsedFolders.has(folder.id)}
                onToggle={() => onToggleFolder(folder.id)}
                onMenu={
                  canMove ? () => void folderMenu(api, folder) : undefined
                }
                styles={styles}
              >
                {rows(run.workspaces)}
              </WorkspaceFolderGroup>
            ) : (
              <Fragment key={run.workspaces[0].id}>
                {rows(run.workspaces)}
              </Fragment>
            );
          })}
    </View>
  );
}

function FolderGroup({
  folder,
  collapsed,
  onToggle,
  onReorder,
  children,
  styles,
}: {
  folder: RepoFolder;
  collapsed: boolean;
  onToggle: () => void;
  onReorder: () => void;
  children: ReactNode;
  styles: Styles;
}) {
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: !collapsed }}
        style={styles.folderHeader}
        onPress={onToggle}
        onLongPress={onReorder}
      >
        <Text
          maxFontSizeMultiplier={CHROME_FONT_SCALE}
          style={styles.folderName}
          numberOfLines={1}
        >
          {folder.name}
        </Text>
        <Chevron collapsed={collapsed} />
      </Pressable>
      {collapsed ? null : children}
    </View>
  );
}

export default function WorkspacesScreen() {
  const state = useAppState();
  const styles = makeStyles(useTheme());
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (id: string) => setCollapsed(toggled(collapsed, id));
  const { refreshing, refresh } = useReconnect();
  const [reordering, setReordering] = useState(false);
  const [dragging, setDragging] = useState(false);
  const canMove = useMacAnswers(startFromAskProbe);
  const startReordering = () => {
    lifted();
    setReordering(true);
  };

  if (!state) return <Loading />;

  const workspaces = activeWorkspaces(state);
  const leads = crossRepoLeads(state);
  const sections = repoSections(state);
  const repoGroup = (repo: Repo) => (
    <RepoGroup
      key={repo.id}
      state={state}
      repo={repo}
      workspaces={workspaces.filter(
        (ws) => ws.repoId === repo.id && !isAcrossRepos(leads, ws),
      )}
      collapsed={collapsed.has(repo.id)}
      collapsedFolders={collapsed}
      canMove={canMove}
      onToggle={() => toggle(repo.id)}
      onToggleFolder={toggle}
      onReorder={startReordering}
      styles={styles}
    />
  );

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={styles.page}
      scrollEnabled={!dragging}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={refresh} />
      }
    >
      {reordering ? (
        <ReorderList
          state={state}
          onDone={() => setReordering(false)}
          onDraggingChange={setDragging}
        />
      ) : (
        <>
          <AcrossRepos
            state={state}
            groups={sidebarEntries(
              workspaces.filter((ws) => isAcrossRepos(leads, ws)),
              leads,
            )}
            leads={leads}
            collapsed={collapsed.has(ACROSS_REPOS)}
            onToggle={() => toggle(ACROSS_REPOS)}
            styles={styles}
          />
          {sections.map(({ folder, repos }) =>
            folder ? (
              <FolderGroup
                key={folder.id}
                folder={folder}
                collapsed={collapsed.has(folder.id)}
                onToggle={() => toggle(folder.id)}
                onReorder={startReordering}
                styles={styles}
              >
                {repos.map(repoGroup)}
              </FolderGroup>
            ) : (
              repos.map(repoGroup)
            ),
          )}
        </>
      )}
      {sections.length === 0 && (
        <Text style={styles.empty}>
          Add a repository in Korev on your Mac to start.
        </Text>
      )}
    </ScrollView>
  );
}

function makeStyles(theme: Theme) {
  return StyleSheet.create({
    page: { padding: 8, paddingBottom: 32 },
    group: { marginBottom: 12 },
    folderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    folderName: {
      color: theme.fg4,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
    },
    repoHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
      paddingHorizontal: 10,
      paddingVertical: 8,
    },
    repoToggle: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 8,
    },
    repoName: {
      flexShrink: 1,
      color: theme.fg1,
      fontSize: 15,
      fontWeight: '600',
    },
    error: { color: theme.dangerText },
    linkedLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: 10,
      paddingTop: 6,
    },
    linkedName: { flexShrink: 1, color: theme.fg3, fontSize: 12 },
    linkedMembers: { paddingLeft: 12 },
    workspaceFolderHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: MIN_TOUCH_TARGET,
      paddingHorizontal: 10,
    },
    workspaceFolderName: { ...TYPE.footnote, flexShrink: 1, color: theme.fg3 },
    stats: { fontFamily: MONO_FONT, fontSize: 11 },
    additions: { color: theme.diffAdd },
    deletions: { color: theme.diffDel },
    dot: {
      width: 7,
      height: 7,
      borderRadius: 4,
      backgroundColor: theme.accent,
    },
    swipeableRow: { backgroundColor: theme.bgApp },
    archiveAction: {
      justifyContent: 'center',
      alignItems: 'center',
      gap: 2,
      paddingHorizontal: 20,
      borderRadius: 8,
      backgroundColor: theme.warning,
    },
    archiveLabel: {
      color: theme.fgOnWarning,
      fontSize: 12,
      fontWeight: '600',
    },
    empty: { padding: 24, color: theme.fg3, textAlign: 'center' },
  });
}
