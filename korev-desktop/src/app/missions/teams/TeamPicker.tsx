import { useCallback, useRef, useState } from 'react';
import { cn, Icon } from '../../../design-system';
import type { AppState } from '../../../shared/model';
import { teamsFor } from '../../../shared/teams';
import { openSettings } from '../../actions';
import { TEAMS_PAGE } from '../../settings/pages';
import { PANEL, useDismiss } from '../../ui/Menu';
import { aboutTeam, teamGroups, teamIcon } from './labels';
import { useFreshTeams } from './team-store';
import { pickedTeam } from './use-picked-team';

const ITEM =
  'flex w-full cursor-pointer items-start gap-2.5 rounded-sm border-0 bg-transparent px-2 py-1.5 text-left text-sm text-fg-1 hover:bg-hover';

export interface TeamPickerProps {
  state: AppState;
  repoIds: string[] | null;
  team: string | null;
  align?: 'left' | 'right';
  onChange: (teamId: string) => void;
}

export function TeamPicker({
  state,
  repoIds,
  team,
  align = 'left',
  onChange,
}: TeamPickerProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(root, open, close);
  const { teams } = useFreshTeams(state);
  const picked = pickedTeam(teams, repoIds, team, state.settings);
  const usable = teamsFor(teams ?? [], repoIds).filter((entry) => entry.team);
  const groups = teamGroups(state, usable).filter(
    (group) => group.teams.length,
  );
  if (!picked) return null;

  function choose(id: string) {
    close();
    onChange(id);
  }

  return (
    <div ref={root} className="relative inline-flex">
      <button
        type="button"
        aria-label={`Team: ${picked.name}`}
        aria-expanded={open}
        className="flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border-2 bg-transparent px-2 text-sm text-fg-2 hover:bg-hover"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={teamIcon(picked.id)} size={13} />
        <span className="max-w-40 truncate">{picked.name}</span>
        <Icon name="chevron-down" size={12} className="text-fg-4" />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label="Team"
          className={cn(
            PANEL,
            'top-[calc(100%+4px)] w-96',
            align === 'left' ? 'left-0' : 'right-0',
          )}
        >
          {groups.map((group) => (
            <div key={group.key} role="group" aria-label={group.title}>
              <div className="px-2 pt-2 pb-1 text-xs font-medium text-fg-3">
                {group.title}
              </div>
              {group.teams.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={entry.id === picked.id}
                  aria-label={entry.name}
                  className={ITEM}
                  onClick={() => choose(entry.id)}
                >
                  <Icon
                    name={teamIcon(entry.id)}
                    size={14}
                    className="mt-0.5 flex-none text-fg-3"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">
                      {entry.name}
                    </span>
                    <span className="block text-xs text-fg-3">
                      {entry.team ? aboutTeam(entry.team) : null}
                    </span>
                  </span>
                  {entry.id === picked.id ? (
                    <Icon
                      name="check"
                      size={14}
                      className="mt-0.5 flex-none text-accent-text"
                    />
                  ) : null}
                </button>
              ))}
            </div>
          ))}
          <div className="my-1 h-px bg-border-1" />
          <button
            type="button"
            role="menuitem"
            className={ITEM}
            onClick={() => openSettings(TEAMS_PAGE)}
          >
            <Icon name="pencil" size={14} className="mt-0.5 text-fg-3" />
            Edit teams
          </button>
        </div>
      ) : null}
    </div>
  );
}
