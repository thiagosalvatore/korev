import type { CSSProperties } from 'react';
import type { DarkTheme, LightTheme } from '../shared/model';
import { SETTING_DEFINITIONS } from '../shared/settings-registry';

function themeChoices<Id extends string>(
  options: readonly { value: Id; label: string }[],
): { id: Id; label: string }[] {
  return options.map(({ value, label }) => ({ id: value, label }));
}

export const DARK_THEMES = themeChoices<DarkTheme>(
  SETTING_DEFINITIONS.darkTheme.options,
);

export const LIGHT_THEMES = themeChoices<LightTheme>(
  SETTING_DEFINITIONS.lightTheme.options,
);

export const ACCENT_SWATCHES: { label: string; color: string }[] = [
  { label: 'Cobalt', color: '#4a72ff' },
  { label: 'Violet', color: '#8b5cf6' },
  { label: 'Pink', color: '#e04f9a' },
  { label: 'Orange', color: '#d97757' },
  { label: 'Green', color: '#2ea66b' },
  { label: 'Teal', color: '#1a9e95' },
  { label: 'Grey', color: '#8a8f98' },
];

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
const DARK_TEXT: Rgb = [15, 18, 23];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const MIN_UI_CONTRAST = 3;
const MIN_TEXT_CONTRAST = 4.5;
const SELECTED_ROW = { light: '#e6e1d5', dark: '#3d3b37' };
const LINK_STEP = 0.05;
const FILL_STEP = 0.02;
const MAX_FILL_DARKENING = 0.2;

const ACCENT_PROPERTIES = [
  '--accent',
  '--accent-hover',
  '--accent-press',
  '--accent-text',
  '--accent-subtle',
  '--accent-border',
  '--accent-fill',
  '--fg-on-accent',
  '--fg-on-fill',
  '--selection-bg',
  '--diff-hunk-bg',
  '--diff-hunk-fg',
] as const;

export function isAccentColor(value: string): boolean {
  return HEX_COLOR.test(value);
}

function parse(hex: string): Rgb {
  return [1, 3, 5].map((start) =>
    parseInt(hex.slice(start, start + 2), 16),
  ) as Rgb;
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, '0')).join('')}`;
}

function mix(color: Rgb, toward: Rgb, amount: number): string {
  return toHex(
    color.map(
      (channel, index) => channel + (toward[index] - channel) * amount,
    ) as Rgb,
  );
}

function alpha([red, green, blue]: Rgb, opacity: number): string {
  return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
}

function luminance(rgb: Rgb): number {
  const [red, green, blue] = rgb.map((channel) => {
    const ratio = channel / 255;
    return ratio <= 0.03928 ? ratio / 12.92 : ((ratio + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function textOn(rgb: Rgb): string {
  const whiteContrast = 1.05 / (luminance(rgb) + 0.05);
  return whiteContrast >= MIN_UI_CONTRAST ? toHex(WHITE) : toHex(DARK_TEXT);
}

export function contrast(first: string, second: string): number {
  const [dark, light] = [first, second]
    .map((hex) => luminance(parse(hex)))
    .sort((left, right) => left - right);
  return (light + 0.05) / (dark + 0.05);
}

function linkColor(rgb: Rgb, light: boolean): string {
  const selectedRow = light ? SELECTED_ROW.light : SELECTED_ROW.dark;
  const toward = light ? BLACK : WHITE;
  let amount = light ? 0.28 : 0.3;
  let color = mix(rgb, toward, amount);
  while (contrast(color, selectedRow) < MIN_TEXT_CONTRAST) {
    amount += LINK_STEP;
    color = mix(rgb, toward, amount);
  }
  return color;
}

function fillColors(rgb: Rgb): { fill: string; text: string } {
  const white = toHex(WHITE);
  for (let amount = 0; amount <= MAX_FILL_DARKENING; amount += FILL_STEP) {
    const fill = mix(rgb, BLACK, amount);
    if (contrast(white, fill) >= MIN_TEXT_CONTRAST)
      return { fill, text: white };
  }
  return { fill: toHex(rgb), text: toHex(DARK_TEXT) };
}

export function accentTokens(
  hex: string,
  light: boolean,
): Record<(typeof ACCENT_PROPERTIES)[number], string> {
  const rgb = parse(hex);
  const text = linkColor(rgb, light);
  const button = fillColors(rgb);
  return {
    '--accent': toHex(rgb),
    '--accent-hover': light ? mix(rgb, BLACK, 0.12) : mix(rgb, WHITE, 0.15),
    '--accent-press': light ? mix(rgb, BLACK, 0.24) : mix(rgb, BLACK, 0.12),
    '--accent-text': text,
    '--accent-subtle': alpha(rgb, light ? 0.09 : 0.14),
    '--accent-border': alpha(rgb, light ? 0.4 : 0.45),
    '--accent-fill': button.fill,
    '--fg-on-accent': textOn(rgb),
    '--fg-on-fill': button.text,
    '--selection-bg': alpha(rgb, light ? 0.22 : 0.35),
    '--diff-hunk-bg': alpha(rgb, light ? 0.08 : 0.07),
    '--diff-hunk-fg': text,
  };
}

export function accentStyle(accent: string, light: boolean): CSSProperties {
  return isAccentColor(accent)
    ? (accentTokens(accent, light) as CSSProperties)
    : {};
}

export function applyAccent(
  root: HTMLElement,
  accent: string,
  light: boolean,
): void {
  if (!isAccentColor(accent)) {
    for (const name of ACCENT_PROPERTIES) root.style.removeProperty(name);
    return;
  }
  for (const [name, value] of Object.entries(accentTokens(accent, light)))
    root.style.setProperty(name, value);
}

export function applyAppearance(
  root: HTMLElement,
  appearance: {
    light: boolean;
    palette: string;
    accent: string;
    newUi?: boolean;
  },
): void {
  root.dataset.theme = appearance.light ? 'light' : 'dark';
  root.dataset.palette = appearance.palette;
  if (appearance.newUi) root.dataset.ui = 'new';
  else delete root.dataset.ui;
  applyAccent(root, appearance.accent, appearance.light);
}
