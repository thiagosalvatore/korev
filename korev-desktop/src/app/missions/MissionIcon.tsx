import { cn, Icon, LOADING_ICON, type IconName } from '../../design-system';
import type { Mission, MissionStatus } from '../../shared/missions';

const ICONS: Record<MissionStatus, { name: IconName; tone: string }> = {
  'needs-you': { name: 'circle-question-mark', tone: 'text-warning-text' },
  'ready-to-merge': { name: 'circle-check', tone: 'text-success-text' },
  answered: { name: 'message-square', tone: 'text-accent-text' },
  working: { name: LOADING_ICON, tone: 'text-fg-3' },
  paused: { name: 'circle-pause', tone: 'text-fg-3' },
  'in-review': { name: 'eye', tone: 'text-fg-3' },
  waiting: { name: 'clock', tone: 'text-fg-3' },
  idle: { name: 'circle', tone: 'text-fg-4' },
  merged: { name: 'git-merge', tone: 'text-fg-3' },
  archived: { name: 'archive', tone: 'text-fg-4' },
};

const PROBLEM = { name: 'triangle-alert', tone: 'text-danger-text' } as const;

export function MissionIcon({ mission }: { mission: Mission }) {
  const need = mission.needs[0]?.kind;
  const broken = need === 'failed' || need === 'stuck';
  const { name, tone } = broken ? PROBLEM : ICONS[mission.status];
  return <Icon name={name} size={15} className={cn('mt-0.5', tone)} />;
}
