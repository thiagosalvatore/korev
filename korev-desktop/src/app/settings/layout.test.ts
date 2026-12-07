import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SETTING_DEFINITIONS } from '../../shared/settings-registry';
import { rowText, SETTINGS_SECTIONS } from './layout';

const SETTINGS_DOCS = path.resolve(
  __dirname,
  '../../../../korev-frontend/content/docs/reference/settings.mdx',
);

const placedRows = SETTINGS_SECTIONS.flatMap((section) =>
  section.groups.flatMap((group) => group.rows),
);

describe('Settings layout', () => {
  it('places every setting that has a row exactly once', () => {
    const shownSettings = Object.entries(SETTING_DEFINITIONS)
      .filter(([, definition]) => 'row' in definition)
      .map(([key]) => key);

    expect(
      [...placedRows].filter((id) => shownSettings.includes(id)).sort(),
    ).toEqual([...shownSettings].sort());
  });

  it('documents every row in the settings reference', () => {
    const docs = readFileSync(SETTINGS_DOCS, 'utf8');
    const missing = placedRows
      .map((id) => rowText(id).label)
      .filter((label) => !docs.includes(label));

    expect(missing).toEqual([]);
  });
});
