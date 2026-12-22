import { describe, expect, it } from 'vitest';
import { SETTING_DEFINITIONS } from '../../shared/settings-registry';
import { searchSections, type RowId } from './layout';
import { pageRowText, SETTINGS_PAGES } from './pages';

const NOT_IN_THE_NEW_UI = [
  'archiveReviews',
  'autoRenameBranches',
  'briefingFocus',
  'briefingLanguage',
  'createPrWith',
  'defaultAgent',
  'defaultPlanMode',
  'explainModel',
  'orchestration',
  'prCheckSeconds',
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

  it('finds a setting by its new words', () => {
    const found = searchSections('work alone', SETTINGS_PAGES, pageRowText);

    expect(
      found.flatMap((page) => page.groups.flatMap((group) => group.rows)),
    ).toEqual<RowId[]>(['maxUnattended']);
  });
});
