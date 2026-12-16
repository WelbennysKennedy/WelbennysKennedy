// Draws every card (light and dark) into profile/cards/ and writes README.md.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const here = new URL('./', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', here)));
const fetched = await readFile(new URL('data/github.json', here)).then(JSON.parse).catch(() => null);
const sample = !fetched;
const data = fetched ?? sampleData();

const THEMES = {
  light: { card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', dim: '#7A5E5A', sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'], accent: '#E1141A', shine: '#FFFFFF' },
  dark: { card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', dim: '#A98F8B', sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'], accent: '#FF5A5E', shine: '#FFE3E0' },
};
const LOOP = 13; // seconds
const LANG = { Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', HTML: '#E34C26', CSS: '#663399', 'Jupyter Notebook': '#DA5B0B' };

// ---------- helpers ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const n = (v) => +v.toFixed(2);
const fmt = (v) => v.toLocaleString('en-US');
function rng(seed) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rect = (x, y, s, fill, extra = '', h = s, r = n(s * 0.2)) => `<rect x="${n(x)}" y="${n(y)}" width="${n(s)}" height="${n(h)}" rx="${r}" fill="${fill}"${extra}/>`;
const anim = (name, delay, inner) => `<g class="${name}" style="animation-delay:${n(delay)}s">${inner}</g>`;

const fontFiles = {};
for (const w of [400, 700]) fontFiles[w] = await readFile(fileURLToPath(import.meta.resolve(`@fontsource/jetbrains-mono/files/jetbrains-mono-latin-${w}-normal.woff2`)));

// Text. `used` collects the characters of the current card, so the font can be cut down.
let used;
function text(x, y, size, fill, str, { weight = 400, anchor = 'start' } = {}) {
  for (const c of String(str)) used[weight].add(c);
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" fill="${fill}"${weight === 700 ? ' font-weight="700"' : ''}${anchor === 'start' ? '' : ` text-anchor="${anchor}"`} xml:space="preserve">${esc(str)}</text>`;
}
const width = (str, size) => String(str).length * size * 0.6; // JetBrains Mono: every letter is 0.6em
function wrap(str, size, max) {
  const lines = [''];
  for (const word of str.split(' ')) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (width(next, size) > max && lines.at(-1)) lines.push(word); else lines[lines.length - 1] = next;
  }
  return lines;
}
const title = (t, name, cmd) => rect(32, 30, 14, t.accent) + text(58, 44, 20, t.text, name, { weight: 700 }) + text(58 + width(name, 20) + 14, 44, 17, t.dim, cmd);
const sampleTag = (t, w) => (sample ? text(w - 32, 44, 15, t.dim, 'Sample data', { anchor: 'end' }) : '');

const CSS = `
text{font-family:JBM,ui-monospace,Menlo,Consolas,monospace}
.in,.pop,.drop,.flip,.wipe,.out,.line,.sweep{animation-duration:${LOOP}s;animation-iteration-count:infinite;animation-fill-mode:backwards;animation-timing-function:ease-out}
.in{animation-name:in}.pop{animation-name:pop;transform-box:fill-box;transform-origin:center}
.drop{animation-name:drop}.flip{animation-name:flip;transform-box:fill-box;transform-origin:center}
.out{animation-name:out;opacity:0}.line{animation-name:line;transform-box:fill-box;transform-origin:top}
.sweep{animation-name:sweep;opacity:0}
@keyframes in{0%{opacity:0}3%,86%{opacity:1}89%,100%{opacity:0}}
@keyframes pop{0%{opacity:0;transform:scale(.2)}2.5%{opacity:1;transform:scale(1.12)}4%,86%{opacity:1;transform:scale(1)}89%,100%{opacity:0;transform:scale(.2)}}
@keyframes drop{0%{opacity:0;transform:translateY(-70px)}3%{opacity:1;transform:translateY(0)}86%{opacity:1;transform:translateY(0)}89%,100%{opacity:0;transform:translateY(0)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}4%,86%{opacity:1;transform:scaleX(1)}89%,100%{opacity:0;transform:scaleX(0)}}
@keyframes out{0%,4%{opacity:1}8%,94%{opacity:0}100%{opacity:1}}
@keyframes line{0%{transform:scaleY(0)}16%,86%{transform:scaleY(1)}90%,100%{transform:scaleY(0)}}
@keyframes sweep{0%,24%{opacity:0;transform:translateX(0)}26%{opacity:.6}36%{opacity:.6;transform:translateX(var(--go))}37%,100%{opacity:0;transform:translateX(var(--go))}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

async function card(file, w, h, label, draw) {
  for (const [mode, t] of Object.entries(THEMES)) {
    used = { 400: new Set(), 700: new Set() };
    const body = draw(t, mode);
    let faces = '';
    for (const weight of [400, 700]) {
      if (!used[weight].size) continue;
      const font = await subsetFont(fontFiles[weight], [...used[weight]].sort().join(''), { targetFormat: 'woff2' });
      faces += `@font-face{font-family:JBM;font-weight:${weight};src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}"><style>${faces}${CSS}</style><rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="14" fill="${t.card}" stroke="${t.border}" stroke-width="2"/>${body}</svg>\n`;
    await writeFile(new URL(`cards/${file}-${mode}.svg`, here), svg);
  }
}

// ---------- icons ----------
const bySlug = Object.fromEntries(Object.values(simpleIcons).filter((i) => i?.slug).map((i) => [i.slug, i]));
const stroke = (d) => ({ d, line: true });
const DRAWN = {
  globe: stroke('M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20M2 12h20M12 2c-6 6-6 14 0 20M12 2c6 6 6 14 0 20'),
  linkedin: stroke('M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1M7.5 10.5V17M7.5 7v.2M11.5 17v-6.5M11.5 13.5c0-4 5-4 5 0V17'),
  sqlmodel: stroke('M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0'),
  rag: stroke('M13 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h8l5 5v2M13 3v5h5M8 12h4M8 16h3M17 13a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7M19.6 19.1L22 21.5'),
  gpt: stroke('M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1h-8l-5 4v-4H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1M8 10.5v.1M12 10.5v.1M16 10.5v.1'),
  fallback: stroke('M8 6l-6 6l6 6M16 6l6 6l-6 6'),
};
function luminance(hex) { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
function icon(slug, x, y, size, t, mono = false) {
  const found = bySlug[slug];
  const i = found ? { d: found.path } : DRAWN[slug] ?? DRAWN.fallback;
  let fill = found && !mono ? `#${found.hex}` : mono ? t.text : t.accent;
  if (contrast(fill, t.sq[0]) < 2) fill = t.text; // a logo must be visible on its tile
  const paint = i.line ? `fill="none" stroke="${fill}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"` : `fill="${fill}"`;
  return `<path transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" d="${i.d}" ${paint}/>`;
}

// ---------- 5x7 pixel font ----------
const GLYPHS = {
  A: '01110100011000111111100011000110001', B: '11110100011000111110100011000111110', C: '01110100011000010000100001000101110', D: '11110100011000110001100011000111110',
  E: '11111100001000011110100001000011111', F: '11111100001000011110100001000010000', G: '01110100011000010111100011000101111', H: '10001100011000111111100011000110001',
  I: '01110001000010000100001000010001110', J: '00111000100001000010000101001001100', K: '10001100101010011000101001001010001', L: '10000100001000010000100001000011111',
  M: '10001110111010110101100011000110001', N: '10001110011010110011100011000110001', O: '01110100011000110001100011000101110', P: '11110100011000111110100001000010000',
  Q: '01110100011000110001101011001001101', R: '11110100011000111110101001001010001', S: '01111100001000001110000010000111110', T: '11111001000010000100001000010000100',
  U: '10001100011000110001100011000101110', V: '10001100011000110001100010101000100', W: '10001100011000110101101011101110001', X: '10001100010101000100010101000110001',
  Y: '10001100010101000100001000010000100', Z: '11111000010001000100010001000011111', ' ': '0'.repeat(35),
};

// ---------- photo: 40x40 brightness grid ----------
const GRID = 40;
async function face() {
  const file = fileURLToPath(new URL(cfg.avatar, here));
  const { data: px, info } = await sharp(await sharp(file).ensureAlpha().clahe({ width: 90, height: 90, maxSlope: 4 }).png().toBuffer()).sharpen({ sigma: 3 }).resize(GRID, GRID, { fit: 'cover', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  const lum = [];
  for (let i = 0; i < GRID * GRID; i++) {
    const o = i * info.channels;
    lum.push(px[o + 3] < 128 ? null : 0.299 * px[o] + 0.587 * px[o + 1] + 0.114 * px[o + 2]);
  }
  // Spread the brightness evenly (half rank, half linear), so features stay readable in 7 shades.
  const sorted = lum.filter((v) => v !== null).sort((a, b) => a - b);
  const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.98)];
  return lum.map((v) => {
    if (v === null) return null;
    const linear = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    return Math.min(6, Math.floor((0.5 * linear + 0.5 * (sorted.findIndex((s) => s >= v) / sorted.length)) * 7));
  });
}
const FACE = {
  dark: ['#3A0E10', '#5A0D12', '#85121A', '#B3141B', '#E1141A', '#FF5A5E', '#FFB0AB'], // dark to bright
  light: ['#5E060A', '#9A0B10', '#C51016', '#E1141A', '#EA5550', '#F08A80', '#F5B5AC'],
};

// ---------- cards ----------
await rm(new URL('cards/', here), { recursive: true, force: true });
await mkdir(new URL('cards/', here), { recursive: true });
const pixels = await face();

await card('header', 1280, 420, `${cfg.fullName}. ${cfg.role}. ${cfg.location}.`, (t, mode) => {
  let out = '';
  const p = 9.1, s = 7.7, ox = 30, oy = 28;
  let empty = '';
  const diag = Array.from({ length: GRID * 2 }, () => '');
  pixels.forEach((v, i) => {
    const x = i % GRID, y = (i / GRID) | 0;
    if (v === null) empty += rect(ox + x * p, oy + y * p, s, t.sq[0]);
    else diag[x + y] += rect(ox + x * p, oy + y * p, s, FACE[mode][v]);
  });
  out += empty + diag.map((g, i) => g && anim('in', i * 0.03, g)).join('');

  const letters = [...cfg.name.toUpperCase()].map((c) => GLYPHS[c] ?? GLYPHS[' ']);
  const cols = letters.length * 6 + 1, rows = 11;
  const left = 430, avail = 1280 - left - 34;
  const pitch = Math.min(22, avail / cols), q = pitch * 0.84, top = 64;
  const rand = rng(7);
  let grid = '', noise = '', clip = '';
  const lit = Array.from({ length: cols }, () => '');
  for (let x = 0; x < cols; x++) for (let y = 0; y < rows; y++) {
    const X = left + x * pitch, Y = top + y * pitch;
    grid += rect(X, Y, q, t.sq[0]);
    const r = rand();
    if (r > 0.45) noise += rect(X, Y, q, t.sq[r > 0.93 ? 3 : r > 0.78 ? 2 : 1]);
    const L = Math.floor((x - 1) / 6), cx = (x - 1) % 6, cy = y - 2;
    if (x > 0 && cx < 5 && cy >= 0 && cy < 7 && letters[L]?.[cy * 5 + cx] === '1') {
      lit[x] += rect(X, Y, q, t.sq[3]);
      clip += rect(X, Y, q, '#fff');
    }
  }
  out += grid + `<g class="out">${noise}</g>` + lit.map((g, i) => g && anim('in', 0.5 + i * 0.035, g)).join('');
  out += `<defs><clipPath id="c">${clip}</clipPath><linearGradient id="g"><stop offset="0" stop-color="${t.shine}" stop-opacity="0"/><stop offset=".5" stop-color="${t.shine}"/><stop offset="1" stop-color="${t.shine}" stop-opacity="0"/></linearGradient></defs>`;
  out += `<g clip-path="url(#c)"><rect class="sweep" style="--go:${n(cols * pitch + 140)}px" x="${left - 140}" y="${top}" width="140" height="${n(rows * pitch)}" fill="url(#g)"/></g>`;
  const base = top + rows * pitch + 62;
  out += anim('in', 1.6, text(left, base, 25, t.text, cfg.role, { weight: 700 }));
  out += anim('in', 1.9, rect(left, base + 27, 14, t.accent) + text(left + 26, base + 41, 20, t.dim, cfg.location));
  return out;
});

const rowH = 46;
await card('about', 1280, 96 + cfg.about.length * rowH, `About: ${cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')}`, (t) => {
  const y0 = 100, last = y0 + (cfg.about.length - 1) * rowH;
  let out = title(t, 'about', 'git log --graph');
  out += `<rect class="line" x="42.5" y="${y0 - 7}" width="3" height="${last - y0}" fill="${t.sq[3]}"/>`;
  cfg.about.forEach((a, i) => {
    const y = y0 + i * rowH, hash = createHash('sha1').update(a.message).digest('hex').slice(0, 7);
    let x = 74, row = text(x, y, 20, t.dim, hash);
    x += width(hash, 20) + 16;
    if (i === 0) { row += text(x, y, 20, t.accent, '(HEAD -> main)', { weight: 700 }); x += width('(HEAD -> main)', 20) + 16; }
    row += text(x, y, 20, t.text, a.message) + text(1248, y, 18, t.dim, a.date, { anchor: 'end' });
    out += anim('pop', 0.2 + i * 0.36, rect(35, y - 16, 18, i === 0 ? t.accent : t.sq[3])) + anim('in', 0.3 + i * 0.36, row);
  });
  return out;
});

const stackRows = Math.ceil(cfg.stack.length / 8);
await card('stack', 1280, 76 + stackRows * 152 + 12, `Stack: ${cfg.stack.map((s) => s.name).join(', ')}`, (t) => {
  const gap = 12, s = (1216 - gap * 7) / 8;
  return title(t, 'stack', `ls ~/stack | wc -l  ${cfg.stack.length}`) + cfg.stack.map((k, i) => {
    const row = Math.floor(i / 8), inRow = Math.min(8, cfg.stack.length - row * 8); // a short last row is centered
    const x = 32 + ((8 - inRow) / 2 + (i % 8)) * (s + gap), y = 70 + Math.floor(i / 8) * 152;
    return anim('flip', 0.1 + i * 0.1, rect(x, y, s, t.sq[0], ` stroke="${t.border}"`, 140, 12) + icon(k.icon, x + s / 2 - 27, y + 26, 54, t) + text(x + s / 2, y + 116, 17, t.text, k.name, { anchor: 'middle' }));
  }).join('');
});

const stats = [['commits', data.stats.commits], ['PRs', data.stats.prs], ['issues', data.stats.issues], ['stars', data.stats.stars], ['repos', data.stats.repos]];
const tag = sample ? ' (sample data)' : '';
await card('stats', 630, 390, `GitHub stats${tag}: ${stats.map(([k, v]) => `${fmt(v)} ${k}`).join(', ')}`, (t) => {
  const max = Math.max(1, ...stats.map(([, v]) => v)), floor = 336, bh = 20;
  let out = title(t, 'stats', 'all time') + sampleTag(t, 630);
  stats.forEach(([k, v], i) => {
    const x = 34 + i * 114, blocks = v ? Math.max(1, Math.round((10 * Math.log(v + 1)) / Math.log(max + 1))) : 0;
    out += rect(x, floor, 106, t.sq[0], '', 4, 2);
    for (let b = 0; b < blocks; b++) out += anim('drop', 0.1 + i * 0.18 + b * 0.1, rect(x + 14, floor - (b + 1) * (bh + 3), 78, t.sq[Math.min(4, 1 + Math.floor((b / 10) * 4))], '', bh, 4));
    out += anim('in', 0.4 + i * 0.18 + blocks * 0.1, text(x + 53, floor - blocks * (bh + 3) - 12, 24, t.text, fmt(v), { weight: 700, anchor: 'middle' }));
    out += text(x + 53, floor + 30, 17, t.dim, k, { anchor: 'middle' });
  });
  return out;
});

// Whole percentages that add up to exactly 100 (largest remainder).
function shares(langs) {
  const all = Object.entries(langs).sort((a, b) => b[1] - a[1]), total = all.reduce((s, [, v]) => s + v, 0);
  if (!total) return [];
  const list = all.slice(0, 5), rest = all.slice(5).reduce((s, [, v]) => s + v, 0);
  if (rest) list.push(['Other', rest]);
  const out = list.map(([name, v]) => ({ name, pct: Math.floor((v / total) * 100), rem: ((v / total) * 100) % 1 }));
  const missing = 100 - out.reduce((s, o) => s + o.pct, 0);
  [...out].sort((a, b) => b.rem - a.rem).slice(0, missing).forEach((o) => o.pct++);
  return out;
}
const langs = shares(data.languages);
await card('languages', 630, 390, `Languages${tag}: ${langs.map((l) => `${l.name} ${l.pct}%`).join(', ')}`, (t, mode) => {
  const fills = [t.sq[3], mode === 'dark' ? '#FFB0AB' : t.sq[4], t.sq[2], mode === 'dark' ? t.sq[4] : '#4A0407', t.sq[1], t.dim];
  let out = title(t, 'languages', '1 square = 1%') + sampleTag(t, 630);
  const cells = langs.flatMap((l, i) => Array(l.pct).fill(fills[i]));
  for (let i = 0; i < 100; i++) {
    const x = 34 + (i % 10) * 29, y = 78 + Math.floor(i / 10) * 29;
    out += rect(x, y, 25, t.sq[0]);
    if (cells[i]) out += anim('pop', 0.1 + i * 0.025, rect(x, y, 25, cells[i]));
  }
  langs.forEach((l, i) => {
    const y = 104 + i * 44, name = l.name === 'Jupyter Notebook' ? 'Jupyter' : l.name;
    out += anim('in', 0.3 + i * 0.35, rect(356, y - 15, 18, fills[i]) + text(386, y, 18, t.text, name) + text(598, y, 18, t.dim, l.pct ? `${l.pct}%` : '<1%', { anchor: 'end' }));
  });
  return out;
});

function streaks(days) {
  let longest = [], run = [];
  for (const d of days) { run = d.count ? [...run, d] : []; if (run.length > longest.length) longest = run; }
  // A day that isn't over yet doesn't break the current streak.
  let end = days.length; if (end && !days[end - 1].count) end--;
  let start = end; while (start > 0 && days[start - 1].count) start--;
  return { longest, current: days.slice(start, end) };
}
const { longest, current } = streaks(data.days);
const day = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const span = (a) => (a.length ? (a.length === 1 ? day(a[0].date) : `${day(a[0].date)} - ${day(a.at(-1).date)}`) : 'no active streak');
const plural = (v) => `${v} ${v === 1 ? 'day' : 'days'}`;
await card('streak', 1280, 290, `Contributions in the last year${tag}: ${fmt(data.total)}. Current streak: ${plural(current.length)}. Longest streak: ${plural(longest.length)}.`, (t) => {
  const p = 17, s = 14, ox = 32, oy = 108;
  let out = title(t, 'streak', 'the last 12 months') + sampleTag(t, 1280);
  const weeks = [];
  let month = '', lastX = -99;
  for (const d of data.days) {
    weeks[d.week] = (weeks[d.week] ?? '') + rect(ox + d.week * p, oy + d.weekday * p, s, t.sq[Math.min(3, d.level)]);
    const m = day(d.date).slice(0, 3);
    if (m !== month) { month = m; const x = ox + d.week * p; if (x - lastX > 40 && d.week < 52) { out += text(x, oy - 12, 14, t.dim, m); lastX = x; } }
  }
  out += weeks.map((g, i) => anim('in', i * 0.03, g)).join('');
  const step = Math.min(0.12, 2.2 / Math.max(1, longest.length));
  out += longest.map((d, i) => anim('pop', 1.9 + i * step, rect(ox + d.week * p, oy + d.weekday * p, s, t.sq[4], ` stroke="${t.text}" stroke-width="1.5"`))).join('');
  [['contributions', fmt(data.total), ''], ['current streak', plural(current.length), span(current)], ['longest streak', plural(longest.length), span(longest)]].forEach(([k, v, sub], i) => {
    const y = 98 + i * 66;
    out += anim('in', 0.5 + i * 0.4, rect(950, y - 24, 4, i === 2 ? t.sq[4] : t.sq[3], '', 50, 2) + text(968, y, 26, t.text, v, { weight: 700 }) + text(968, y + 23, 14, t.dim, sub ? `${k}, ${sub}` : k));
  });
  return out;
});

await card('projects', 1280, 74, 'Projects', (t) => title(t, 'projects', 'ls ~/projects'));
for (const [i, p] of cfg.projects.entries()) {
  await card(`project-${i + 1}`, 630, 226, `${p.name}: ${p.description} ${p.language}. ${p.tags.join(', ')}.`, (t) => {
    let out = anim('pop', 0.1 + i * 0.15, rect(32, 34, 18, t.accent)) + anim('in', 0.2 + i * 0.15, text(64, 51, 23, t.text, p.name, { weight: 700 }));
    wrap(p.description, 18, 566).slice(0, 3).forEach((l, j) => { out += anim('in', 0.45 + i * 0.15 + j * 0.15, text(32, 92 + j * 27, 18, t.dim, l)); });
    out += `<circle cx="40" cy="189" r="7" fill="${LANG[p.language] ?? t.accent}" stroke="${t.dim}" stroke-width=".7"/>` + text(56, 195, 17, t.text, p.language);
    let x = 56 + width(p.language, 17) + 22;
    p.tags.forEach((g, j) => {
      const w = width(g, 15) + 22;
      out += anim('pop', 0.8 + i * 0.15 + j * 0.15, rect(x, 173, w, t.sq[0], ` stroke="${t.border}"`, 32, 6) + text(x + 11, 194, 15, t.text, g));
      x += w + 10;
    });
    return out;
  });
}

for (const [i, l] of cfg.links.entries()) {
  await card(`link-${i + 1}`, 300, 84, l.name, (t) => {
    const w = 34 + 14 + width(l.name, 23), x = (300 - w) / 2;
    return anim('pop', 0.1 + i * 0.2, icon(l.icon, x, 25, 34, t, true)) + text(x + 48, 50, 23, t.text, l.name, { weight: 700 });
  });
}

await card('footer', 1280, 150, 'git push origin main: Everything up-to-date', (t) => {
  let out = text(32, 48, 20, t.accent, '$', { weight: 700 }) + anim('in', 0.1, text(56, 48, 20, t.text, 'git push origin main'));
  const count = 58, p = 1216 / count;
  for (let i = 0; i < count; i++) {
    out += rect(32 + i * p, 68, p - 4, t.sq[0]);
    out += anim('pop', 0.5 + i * 0.035, rect(32 + i * p, 68, p - 4, t.sq[1 + Math.floor((i / count) * 4)]));
  }
  return out + anim('in', 2.7, text(32, 124, 20, t.dim, 'Everything up-to-date'));
});

// ---------- README ----------
const pic = (file, alt, w) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${file}-dark.svg"><img src="profile/cards/${file}-light.svg" width="${w}" alt="${esc(alt)}"></picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const pairs = [];
cfg.projects.forEach((p, i) => { (pairs[i >> 1] ??= []).push(link(p.url, pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%'))); });
const readme = [
  '<!-- Generated by profile/render.mjs. Edit profile/config.json instead. -->',
  '<div align="center">', '',
  pic('header', `${cfg.fullName}. ${cfg.role}. ${cfg.location}.`, '100%'), '',
  pic('about', `About: ${cfg.about.map((a) => `${a.message} (${a.date})`).join('; ')}`, '100%'), '',
  pic('stack', `Stack: ${cfg.stack.map((s) => s.name).join(', ')}`, '100%'), '',
  `${pic('stats', `GitHub stats${tag}: ${stats.map(([k, v]) => `${fmt(v)} ${k}`).join(', ')}`, '49%')}\n${pic('languages', `Languages${tag}: ${langs.map((l) => `${l.name} ${l.pct}%`).join(', ')}`, '49%')}`, '',
  pic('streak', `${fmt(data.total)} contributions in the last year${tag}, longest streak ${plural(longest.length)}`, '100%'), '',
  pic('projects', 'Projects', '100%'), '',
  pairs.map((p) => p.join('\n')).join('\n\n'), '',
  cfg.links.map((l, i) => link(l.url, pic(`link-${i + 1}`, l.name, '23%'))).join('\n'), '',
  pic('footer', 'git push origin main: Everything up-to-date', '100%'), '',
  '</div>', '',
].join('\n');
await writeFile(new URL('../README.md', here), readme);

// Local preview of both modes at GitHub's README width (git-ignored).
const pane = (mode, bg) => `<section style="background:${bg}"><div>${readme.replace(/<!--.*?-->/s, '').replace(/<source[^>]*>/g, '').replaceAll('-light.svg', `-${mode}.svg`).replaceAll('profile/cards/', 'cards/').replace(/\n\n/g, '</p><p>')}</div></section>`;
await writeFile(new URL('preview.html', here), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Preview</title><style>body{margin:0}section{padding:24px}section>div{max-width:846px;margin:auto}p{margin:0 0 16px}img{max-width:100%;vertical-align:middle}</style>${pane('dark', '#0d1117')}${pane('light', '#ffffff')}`);
console.log(`Rendered the cards with ${sample ? 'SAMPLE' : 'real'} data.`);

function sampleData() {
  const rand = rng(42), days = [], today = new Date();
  const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 364));
  start.setUTCDate(start.getUTCDate() - start.getUTCDay());
  for (let i = 0, d = start; d <= today; i++, d = new Date(d.getTime() + 864e5)) {
    const level = (i > 200 && i < 219) ? 1 + Math.floor(rand() * 4) : rand() < 0.5 ? 0 : 1 + Math.floor(rand() * 4);
    days.push({ date: d.toISOString().slice(0, 10), week: Math.floor(i / 7), weekday: i % 7, count: level * 2, level });
  }
  return { stats: { commits: 500, prs: 20, issues: 10, stars: 15, repos: 30 }, languages: { Python: 50, JavaScript: 20, TypeScript: 12, HTML: 10, CSS: 8 }, total: days.reduce((s, d) => s + d.count, 0), days };
}
