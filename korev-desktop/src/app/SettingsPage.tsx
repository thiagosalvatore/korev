import { useEffect, useState, type ReactNode } from 'react';
import { cn, Icon, Input, type IconName } from '../design-system';
import { type AppState } from '../shared/model';
import { DRAG_REGION, TRAFFIC_LIGHT_GUTTER } from './layout';
import { RepoSettings } from './settings/RepoSettings';
import { rowText, searchSections, SETTINGS_SECTIONS } from './settings/layout';
import {
  SettingsSearchResults,
  SettingsSectionBody,
} from './settings/SettingsSections';
import { setUi, useUi } from './ui-store';

function NavButton({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex h-7 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-2 text-left text-sm text-fg-2 hover:bg-hover hover:text-fg-1',
        active && 'bg-active text-fg-1',
      )}
      onClick={onClick}
    >
      <Icon name={icon} size={14} className="text-fg-3" />
      <span className="truncate">{label}</span>
    </button>
  );
}

function isTextField(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  );
}

export function SettingsPage({
  state,
  section,
}: {
  state: AppState;
  section: string;
}) {
  const sidebar = useUi((ui) => ui.sidebar);
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const repo = section.startsWith('repo:')
    ? state.repos.find((entry) => `repo:${entry.id}` === section)
    : null;
  const current =
    SETTINGS_SECTIONS.find((entry) => entry.id === section) ??
    (repo ? null : SETTINGS_SECTIONS[0]);
  const go = (id: string) => {
    setQuery('');
    setUi({ page: { kind: 'settings', section: id } });
  };

  useEffect(() => {
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isTextField(event.target)) {
        setUi({ page: { kind: 'workspace' } });
      }
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, []);

  let body: ReactNode = null;
  if (searching)
    body = (
      <SettingsSearchResults
        query={query}
        sections={searchSections(query, SETTINGS_SECTIONS, rowText)}
        state={state}
      />
    );
  else if (repo) body = <RepoSettings state={state} repo={repo} />;
  else if (current)
    body = <SettingsSectionBody section={current} state={state} />;

  const title = repo ? repo.name : current?.label;

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <div
        className={cn(
          'flex h-11 flex-none items-center border-b border-border-1 px-4',
          DRAG_REGION,
          !sidebar && TRAFFIC_LIGHT_GUTTER,
        )}
      >
        <span className="text-sm font-semibold text-fg-1">Settings</span>
      </div>
      <div className="flex min-h-0 flex-1">
        <nav
          aria-label="Settings sections"
          className="flex w-56 flex-none flex-col gap-0.5 overflow-y-auto border-r border-border-1 p-2"
        >
          <Input
            icon="search"
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
            className="mb-2"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {SETTINGS_SECTIONS.map((entry) => (
            <NavButton
              key={entry.id}
              active={!searching && current?.id === entry.id}
              icon={entry.icon}
              label={entry.label}
              onClick={() => go(entry.id)}
            />
          ))}
          <div className="mt-4 mb-1 px-2 type-overline text-fg-4">
            Repositories
          </div>
          {state.repos.map((entry) => (
            <NavButton
              key={entry.id}
              active={!searching && repo?.id === entry.id}
              icon="folder-git-2"
              label={entry.name}
              onClick={() => go(`repo:${entry.id}`)}
            />
          ))}
        </nav>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[720px] px-8 py-8">
            <h1 className="m-0 mb-4 type-h2 text-fg-1">
              {searching ? 'Search results' : title}
            </h1>
            {body}
          </div>
        </div>
      </div>
    </div>
  );
}
