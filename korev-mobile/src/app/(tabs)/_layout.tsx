import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { homeBadgeCount, reviewsWaiting } from '../../home';
import { useAppState } from '../../hooks';
import { openNewMission } from '../../navigation';
import { useOpenTappedWorkspace } from '../../push';
import { useTheme } from '../../theme';

function badgeText(count: number) {
  return count ? String(count) : null;
}

export default function TabsLayout() {
  const theme = useTheme();
  const state = useAppState();
  useOpenTappedWorkspace();
  const missionsBadge = badgeText(state ? homeBadgeCount(state) : 0);
  const reviewsBadge = badgeText(state ? reviewsWaiting(state) : 0);

  return (
    <NativeTabs
      tintColor={theme.accentText}
      badgeBackgroundColor={theme.warning}
      badgeTextColor={theme.fgOnWarning}
    >
      <NativeTabs.Trigger name="(workspaces)">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house" md="home" />
        {missionsBadge ? (
          <NativeTabs.Trigger.Badge>{missionsBadge}</NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(pulls)">
        <NativeTabs.Trigger.Label>Pull requests</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="arrow.triangle.pull" md="merge" />
        {reviewsBadge ? (
          <NativeTabs.Trigger.Badge>{reviewsBadge}</NativeTabs.Trigger.Badge>
        ) : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="(scheduled)">
        <NativeTabs.Trigger.Label>Scheduled</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="calendar.badge.clock" md="schedule" />
      </NativeTabs.Trigger>
      <NativeTabs.Trigger
        name="create"
        role="search"
        disabled
        listeners={{ tabPress: () => openNewMission() }}
      >
        <NativeTabs.Trigger.Label>New mission</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="plus" md="add" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
