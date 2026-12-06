import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { palette } from '@taskflow/theme';
import { colors, semantic, withAlpha } from '../src/theme/colors';

describe('theme/colors', () => {
  // The values are upstream's (shared/theme/tokens.json): this suite checks how the app uses them,
  // never the values themselves, so a token change synced from upstream does not break it.
  const HEX = /^#[0-9a-f]{6}$/i;
  const RGBA = /^rgba\(\d{1,3}, \d{1,3}, \d{1,3}, (0|1|0?\.\d+)\)$/;

  it('renders with the tokens the web app uses (shared/theme/tokens.json)', () => {
    expect(colors).toBe(palette);
    expect(semantic.accent).toBe(colors.gold.main);
    expect(semantic['fg-muted']).toBe(colors.text.secondary);
  });

  it('makes a translucent tint of an opaque token', () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(colors.status.approved.slice(i, i + 2), 16));
    expect(withAlpha(colors.status.approved, 0.12)).toBe(`rgba(${r}, ${g}, ${b}, 0.12)`);
  });

  // Every token the app reads exists and is a colour React Native can draw.
  it.each([
    ['obsidian', ['bg', 'card', 'surface', 'border', 'muted', 'inputBg', 'dark'], HEX],
    ['gold', ['main', 'bright', 'light', 'dark'], HEX],
    ['gold', ['dim', 'border'], RGBA],
    ['text', ['primary', 'secondary', 'muted', 'dark'], HEX],
    ['status', ['pending', 'approved', 'denied', 'info'], HEX],
  ] as const)('has %s colours %j', (group, keys, format) => {
    const tokens = colors[group] as Record<string, string>;
    for (const key of keys) expect(tokens[key]).toMatch(format);
  });

  describe('WCAG AA contrast', () => {
    /** WCAG 2.x relative luminance of an opaque #rrggbb colour. */
    const luminance = (hex: string): number => {
      const [r, g, b] = [1, 3, 5].map((i) => {
        const channel = parseInt(hex.slice(i, i + 2), 16) / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string): number => {
      const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
      return (light + 0.05) / (dark + 0.05);
    };

    // Obsidian tokens rendered behind text (border/muted/light are not text backgrounds).
    const surfaces = {
      bg: colors.obsidian.bg,
      card: colors.obsidian.card,
      surface: colors.obsidian.surface,
      inputBg: colors.obsidian.inputBg,
      dark: colors.obsidian.dark,
    };
    const textTokens = {
      'text.primary': colors.text.primary,
      'text.secondary': colors.text.secondary,
      'text.muted': colors.text.muted,
      'gold.main': colors.gold.main,
      'gold.bright': colors.gold.bright,
      'gold.light': colors.gold.light,
      'status.pending': colors.status.pending,
      'status.approved': colors.status.approved,
      'status.denied': colors.status.denied,
      'status.info': colors.status.info,
    };

    it.each(Object.entries(textTokens))('%s reaches 4.5:1 on every dark surface', (_name, fg) => {
      for (const bg of Object.values(surfaces)) {
        expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('keeps dark labels readable on gold fills (buttons, selected slots, completed steps)', () => {
      for (const fill of [colors.gold.main, colors.gold.bright, colors.gold.light]) {
        expect(contrast(colors.text.dark, fill)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(colors.obsidian.bg, fill)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  it('has no hard-coded colours in the app source (use colors, semantic or withAlpha)', () => {
    const offenders: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name) && !path.endsWith(join('theme', 'colors.ts'))) {
          readFileSync(path, 'utf8')
            .split('\n')
            .forEach((line, i) => {
              if (/['"`](#[0-9a-f]{3,8}|rgba?\()/i.test(line)) offenders.push(`${path}:${i + 1}`);
            });
        }
      }
    };
    walk(join(__dirname, '..', 'src'));
    expect(offenders).toEqual([]);
  });
});
