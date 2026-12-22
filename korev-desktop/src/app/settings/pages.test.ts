import { describe, expect, it } from 'vitest';
import { REPO_SETTING_KEYS } from '../../shared/repo-settings';
import { SETTING_DEFINITIONS } from '../../shared/settings-registry';
import { searchSections, type RowId } from './layout';
import { pageRowText, SETTINGS_PAGES } from './pages';
import { REPO_PAGE } from './repo-layout';

const NOT_IN_THE_NEW_UI = [
  'archiveReviews',
  'autoRenameBranches',
  'briefingFocus',
  'briefingLanguage',
  'createPrWith',
  'defaultAgent',
  'defaultPlanMode',
  'explainModel',
  'notificationSoundFile',
  'orchestration',
  'prCheckSeconds',
];

const REPO_OPTIONS_NOT_IN_THE_NEW_UI = [
  'agentReview',
  'check',
  'checks',
  'spotlightTesting',
];

const placedRows: string[] = SETTINGS_PAGES.flatMap((page) =>
  page.groups.flatMap((group) => group.rows),
);

describe('Settings pages', () => {
  it('place every setting once, except those that the new UI drops', () => {
    const shownSettings = Object.entries(SETTING_DEFINITIONS)
      .filter(([, definition]) => 'row' in definition)
      .map(([key]) => key);

    expect(
      [
        ...placedRows.filter((id) => shownSettings.includes(id)),
        ...NOT_IN_THE_NEW_UI,
      ].sort(),
    ).toEqual(shownSettings.sort());
  });

  it('place every option of a repository once, except those that the new UI drops', () => {
    const placed: string[] = REPO_PAGE.groups.flatMap((group) => group.rows);

    expect(
      [
        ...placed.filter((id) =>
          (REPO_SETTING_KEYS as readonly string[]).includes(id),
        ),
        ...REPO_OPTIONS_NOT_IN_THE_NEW_UI,
      ].sort(),
    ).toEqual([...REPO_SETTING_KEYS].sort());
  });

  it('finds a setting by its new words', () => {
    const found = searchSections('work alone', SETTINGS_PAGES, pageRowText);

    expect(
      found.flatMap((page) => page.groups.flatMap((group) => group.rows)),
    ).toEqual<RowId[]>(['maxUnattended']);
  });
});
