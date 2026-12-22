import { useEffect, useState, type ReactNode } from 'react';
import { Button, cn, Icon, Input } from '../../design-system';
import type { AppState, Repo } from '../../shared/model';
import { repoSections } from '../../shared/workspaces';
import { openSettings } from '../actions';
import { DRAG_REGION } from '../layout';
import { RepoAvatar } from '../RepoAvatar';
import { AddRepositoryMenu } from '../Sidebar';
import { RowTextContext } from '../settings/controls';
import { SoundMenuRow } from '../settings/general-rows';
import { searchSections } from '../settings/layout';
import {
  EditClaudeAccountsRow,
  EditSnippetsRow,
  FavouriteModelsRow,
} from '../settings/page-rows';
import {
  pageRowText,
  REPOSITORIES_PAGE,
  SETTINGS_PAGES,
  TEAMS_PAGE,
} from '../settings/pages';
import { ReviewAndExplainModelRow } from '../settings/pull-request-rows';
import { REPO_PAGE } from '../settings/repo-layout';
import { RepoSettings } from '../settings/RepoSettings';
import {
  SettingsSearchResults,
  SettingsSectionBody,
  type SectionLook,
} from '../settings/SettingsSections';
import { useUi } from '../ui-store';
import { closeSettings } from './navigation';
import { TEAM_SECTION } from './teams/team-store';
import { TeamsSettings } from './teams/TeamsSettings';

export interface SettingsPageProps {
  state: AppState;
  section: string;
}

const REPO_SECTION = 'repo:';
const PAGE_OF_SECTION: Record<string, string> = {
  [REPO_SECTION]: REPOSITORIES_PAGE,
  [TEAM_SECTION]: TEAMS_PAGE,
};
const TEXT_FIELD = 'textarea, input:not([type=checkbox], [type=color])';

const LOOK: SectionLook = {
  titleClass: 'm-0 mb-1 text-md font-semibold text-fg-1',
  rows: {
    claudeAccount: EditClaudeAccountsRow,
    loadout: FavouriteModelsRow,
    notificationSound: SoundMenuRow,
    reviewModel: ReviewAndExplainModelRow,
    snippets: EditSnippetsRow,
  },
};

const NAV_ROW =
  'flex h-control-md w-full flex-none cursor-pointer items-center gap-2.5 rounded-md border-0 bg-transparent px-2 text-left text-sm font-medium text-fg-2 hover:bg-hover aria-[current=page]:bg-active aria-[current=page]:text-fg-1';

function pageAt(section: string) {
  const owner = Object.keys(PAGE_OF_SECTION).find((prefix) =>
    section.startsWith(prefix),
  );
  const id = owner ? PAGE_OF_SECTION[owner] : section;
  return SETTINGS_PAGES.find((page) => page.id === id) ?? SETTINGS_PAGES[0];
}

function SettingsNav({
  current,
  query,
  onQuery,
}: {
  current: string | null;
  query: string;
  onQuery: (query: string) => void;
}) {
  return (
    <nav
      aria-label="Settings"
      className="flex w-52 flex-none flex-col gap-px overflow-y-auto border-r border-border-1 px-2 pb-3"
    >
      <div className={cn('h-12 flex-none', DRAG_REGION)} />
      <button type="button" className={NAV_ROW} onClick={closeSettings}>
        <Icon name="arrow-left" size={15} />
        Back
      </button>
      <Input
        icon="search"
        type="search"
        aria-label="Search settings"
        placeholder="Search settings"
        className="my-2 flex-none"
        value={query}
        onChange={(event) => onQuery(event.target.value)}
      />
      {SETTINGS_PAGES.map((page) => (
        <button
          key={page.id}
          type="button"
          aria-current={page.id === current ? 'page' : undefined}
          className={NAV_ROW}
          onClick={() => openSettings(page.id)}
        >
          {page.label}
        </button>
      ))}
    </nav>
  );
}

function RepoRow({ repo }: { repo: Repo }) {
  return (
    <div className="relative flex items-center gap-3 rounded-lg bg-surface p-3 hover:bg-raised">
      <RepoAvatar repo={repo} />
      <div className="min-w-0 flex-1">
        <button
          type="button"
          className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-sm font-medium text-fg-1 after:absolute after:inset-0 after:rounded-lg focus-visible:shadow-none focus-visible:after:shadow-focus"
          onClick={() => openSettings(`${REPO_SECTION}${repo.id}`)}
        >
          {repo.name}
        </button>
        <div className="truncate font-mono text-xs text-fg-3">{repo.path}</div>
      </div>
      <Icon name="chevron-right" size={14} className="text-fg-3" />
    </div>
  );
}

function RepoList({ state }: { state: AppState }) {
  const sections = repoSections(state);
  const loose = sections.filter(({ folder }) => !folder);
  const groups = [
    ...sections.filter(({ folder }) => folder),
    { folder: null, repos: loose.flatMap(({ repos }) => repos) },
  ].filter(({ repos }) => repos.length);
  return groups.map(({ folder, repos }) => (
    <section
      key={folder?.id ?? ''}
      aria-label={folder?.name ?? 'No folder'}
      className="mb-6"
    >
      {folder ? (
        <h2 className="m-0 mb-2 text-xs font-medium text-fg-3">
          {folder.name}
        </h2>
      ) : null}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {repos.map((repo) => (
          <RepoRow key={repo.id} repo={repo} />
        ))}
      </div>
    </section>
  ));
}

function AddRepository() {
  return (
    <div className="mb-8">
      <AddRepositoryMenu
        trigger={(toggle) => (
          <Button size="sm" variant="secondary" icon="plus" onClick={toggle}>
            Add repository
          </Button>
        )}
      />
    </div>
  );
}

function RepoPage({ state, repo }: { state: AppState; repo: Repo }) {
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon="arrow-left"
        className="mb-3 -ml-2"
        onClick={() => openSettings(REPOSITORIES_PAGE)}
      >
        All repositories
      </Button>
      <div className="flex items-center gap-2.5">
        <RepoAvatar repo={repo} />
        <h1 className="m-0 min-w-0 truncate type-h2 text-fg-1">{repo.name}</h1>
      </div>
      <p className="mt-1 mb-6 text-xs text-fg-3">
        <span className="font-mono select-text">{repo.path}</span>. “Shared”
        values come from the repository, so everyone who works in it gets them.
      </p>
      <RepoSettings state={state} repo={repo} layout={REPO_PAGE} />
    </>
  );
}

function PageBody({ state, section }: SettingsPageProps) {
  const page = pageAt(section);
  const repo = state.repos.find(({ id }) => `${REPO_SECTION}${id}` === section);
  if (repo) return <RepoPage state={state} repo={repo} />;
  if (page.id === TEAMS_PAGE)
    return <TeamsSettings state={state} section={section} />;
  return (
    <>
      <PageTitle>{page.label}</PageTitle>
      {page.id === REPOSITORIES_PAGE ? (
        <>
          <RepoList state={state} />
          <AddRepository />
        </>
      ) : null}
      <SettingsSectionBody section={page} state={state} look={LOOK} />
    </>
  );
}

function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="m-0 mb-6 type-h2 text-fg-1">{children}</h1>;
}

function useCloseOnEscape() {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement && event.target.matches(TEXT_FIELD);
      if (event.key === 'Escape' && !event.defaultPrevented && !typing)
        closeSettings();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, []);
}

export function SettingsPage({ state, section }: SettingsPageProps) {
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const route = useUi((ui) => ui.missionPage);
  useEffect(() => setQuery(''), [route]);
  useCloseOnEscape();
  return (
    <RowTextContext value={pageRowText}>
      <div className="flex min-h-0 flex-1">
        <SettingsNav
          current={searching ? null : pageAt(section).id}
          query={query}
          onQuery={setQuery}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <div className={cn('h-6 flex-none', DRAG_REGION)} />
          <div
            key={searching ? 'search' : section}
            className="min-h-0 flex-1 overflow-y-auto"
          >
            <div className="max-w-[1240px] px-8 pb-8">
              {searching ? (
                <>
                  <PageTitle>Search results</PageTitle>
                  <SettingsSearchResults
                    query={query}
                    sections={searchSections(
                      query,
                      SETTINGS_PAGES,
                      pageRowText,
                    )}
                    state={state}
                    look={LOOK}
                  />
                </>
              ) : (
                <PageBody state={state} section={section} />
              )}
            </div>
          </div>
        </div>
      </div>
    </RowTextContext>
  );
}
