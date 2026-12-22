import { Badge, Button, Icon, type IconName } from '../../../design-system';
import type { AppState } from '../../../shared/model';
import { AUTO_TEAM_ID } from '../../../shared/teams';
import { openSettings } from '../../actions';
import { update } from '../../settings/controls';
import { TEAMS_PAGE } from '../../settings/pages';

export function BackToTeams() {
  return (
    <Button
      size="sm"
      variant="ghost"
      icon="arrow-left"
      className="mb-3 -ml-2"
      onClick={() => openSettings(TEAMS_PAGE)}
    >
      All teams
    </Button>
  );
}

export function FileTag({
  icon,
  path,
  about,
}: {
  icon: IconName;
  path: string;
  about: string;
}) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className="inline-flex h-6 min-w-0 items-center gap-1.5 rounded-sm border border-border-1 bg-raised px-2 font-mono text-xs text-fg-2">
        <Icon name={icon} size={12} className="flex-none" />
        <span className="truncate">{path}</span>
      </span>
      <span className="text-xs text-fg-3">{about}</span>
    </div>
  );
}

export function MakeDefault({ state, id }: { state: AppState; id: string }) {
  if (id === (state.settings.defaultTeam ?? AUTO_TEAM_ID))
    return <Badge tone="accent">Default for new missions</Badge>;
  return (
    <Button
      size="sm"
      variant="ghost"
      onClick={() => update({ defaultTeam: id === AUTO_TEAM_ID ? null : id })}
    >
      Make default
    </Button>
  );
}
