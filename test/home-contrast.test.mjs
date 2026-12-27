import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const luminance = hex => {
  const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
test('home report and condition links have normal-text contrast on light surfaces', () => {
  const selectors = [/\.hero-chips \.hero-chip-report\{[^}]*color:(#[0-9a-f]{6})/i, /\.hero-chips \.hero-chip-report:hover\{[^}]*color:(#[0-9a-f]{6})/i, /\.condition-hub-card \.text-link\{[^}]*color:(#[0-9a-f]{6})/i];
  assert.match(css, /--surface:#f5f5f7/i);
  for (const selector of selectors) {
    const color = css.match(selector)?.[1];
    assert.ok(color, `missing color for ${selector}`);
    for (const background of ['#ffffff', '#f5f5f7']) assert.ok(ratio(color, background) >= 4.5, `${color} on ${background}`);
  }
});
test('brand subtitle has normal-text contrast on light surfaces', () => {
    const color = css.match(/\.brand-name small\{[^}]*color:(#[0-9a-f]{6})/i)?.[1];
    assert.ok(color, 'missing brand subtitle color');
    for (const background of ['#ffffff', '#f5f5f7']) assert.ok(ratio(color, background) >= 4.5);
});
