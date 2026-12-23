/**
 * Measures the game screen and the waiting room in a real browser: `npm run test:layout`.
 *
 * In every mode that has something to tap in the bar, with a full rack, at some hundred window sizes from 320 to 1600 px:
 *  - no button's centre is covered by another element,
 *  - the round buttons lie neither on the bar nor on each other nor outside the window, and
 *  - "Masadan kalk" keeps its distance from what is tapped in a hurry.
 *
 * A night (`--only=gece`): its program in the waiting room, the sign during a game, the bet slip, the result with the table and
 * the end of the night. There as well no button is covered, and nothing sticks out of the page of the notebook.
 *
 * In the waiting room, with 2 to 6 seats, long names, teams, empty chairs and bots: no button's centre is covered, and the
 * small X that removes a bot is free on its whole area.
 *
 * Needs an installed Chrome, Edge or Chromium (`BROWSER=/path/to/it` for another one) and nothing else: Node speaks to it
 * over its own WebSocket. `--only=esir` for one mode, `--only=oda` for the waiting room (`--room=n=6` for some of them), `--shots=dir` keeps a picture of the usual sizes.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = option('only');
const shots = option('shots');

const MODES = ['esir', 'istaka', 'gizli', 'zar', 'barut', 'caydanlik'].filter((m) => !only || m === only);
/** Real screens, then a sweep over the widths, with both sides of every breakpoint. */
const SCREENS = [
  [320, 568], [360, 640], [375, 667], [390, 844], [412, 915], [430, 932], [568, 320], [640, 360], [667, 375], [740, 360], [844, 390], [932, 430],
  [600, 960], [768, 1024], [800, 600], [1024, 600], [1024, 768], [1180, 820], [1280, 720], [1366, 650], [1366, 768], [1440, 900], [1600, 900],
];
const WIDTHS = [...new Set([...Array.from({ length: 33 }, (_, i) => 320 + i * 40), 385, 386, 899, 1087, 1088, 1199, 1399, 1439])].sort((a, b) => a - b);
const HEIGHTS = [320, 360, 430, 540, 541, 600, 650, 768, 900];
const SIZES = [...SCREENS, ...WIDTHS.flatMap((w) => HEIGHTS.filter((h) => h <= w * 2.4 && w <= h * 2.6).map((h) => [w, h]))];
/** The waiting room scrolls, so there the width decides. */
const ROOM_SIZES = [...SCREENS, ...WIDTHS.map((w) => [w, w < 600 ? 780 : 720])];
const ROOMS = [2, 3, 4, 5, 6].flatMap((n) => [`n=${n}&adlar`, `n=${n}&uzun`]).concat('n=4&uzun&takim=2v2', 'n=6&uzun&takim=2v2v2').filter((r) => r.includes(option('room') ?? ''));
const PROGRAM = 'simsek,esir,meydan,zar,barut';
/** What a night looks like, each with the smallest and the largest number of people. `press`: tapped before measuring. */
const NIGHTS = [
  { name: 'program', url: `mock=masa&n=6&uzun&kadro=ogretmen&gece=${PROGRAM}`, ready: '.gece-program' },
  { name: 'program, a tile picked', url: `mock=masa&n=2&uzun&gece=simsek,esir,zar,barut,taht,istaka`, ready: '.gece-program', press: '.el-tasi[type=button]' },
  { name: 'between two games', url: `mock=masa&n=6&uzun&kadro=ogretmen&oynanan=2&gece=${PROGRAM}`, ready: '.gece-arada .gece-defteri' },
  { name: 'sign in the game', url: `mock=oyun&n=6&uzun&tek&durum=dolu&kadro=dayi&oynanan=1&gece=${PROGRAM}`, ready: '.gece-isareti', game: true },
  { name: 'sign, planning in secret', url: `mock=oyun&n=2&uzun&tek&durum=dolu&kadro=dayi&oynanan=1&gece=zar,gizli`, ready: '.gece-isareti', game: true },
  { name: 'table in the game', url: `mock=oyun&n=6&uzun&tek&kadro=dayi&oynanan=2&gece=${PROGRAM}`, ready: '.gece-isareti', press: '.gece-isareti', root: 'dialog[open]' },
  { name: 'bet slip', url: `mock=oyun&mod=esir&n=6&uzun&tek&kadro=dayi&bahis=900&bahisler`, ready: '.bahis-fisi', root: '.bahis-fisi, .araclar' },
  { name: 'bet slip, teams', url: `mock=oyun&mod=meydan&n=6&uzun&takim=2v2v2&tek&kadro=dayi&bahis=900`, ready: '.bahis-fisi', root: '.bahis-fisi, .araclar' },
  { name: 'bet slip put away', url: `mock=oyun&mod=gizli&n=4&uzun&tek&kadro=dayi&bahis=900`, ready: '.bahis-fisi', press: '.bahis-kaldir', game: true },
  { name: 'bet lost', url: `mock=oyun&mod=esir&n=6&uzun&tek&kadro=dayi&bahis=900&bahsim=3&yandi=3`, ready: '.bahisciler.yandi', game: true },
  { name: 'only bots left, bets open', url: `mock=oyun&mod=esir&n=5&uzun&tek&kadro=dayi,tekir&bahis=900&bahsim=3&bahisler&yandi=1,2`, ready: '.uzakta', game: true },
  { name: 'result', url: `mock=sonuc&mod=meydan&n=6&uzun&oynanan=2&bahisler&kadro=dayi&gece=${PROGRAM}`, ready: '.sonuc .gece-defteri', root: '.sonuc' },
  { name: 'result, teams', url: 'mock=sonuc&mod=zar&n=6&uzun&takim=2v2v2&oynanan=1&kadro=dayi,kahveci&gece=esir,zar,barut', ready: '.sonuc .gece-defteri', root: '.sonuc' },
  { name: 'end of the night', url: `mock=sonuc&mod=barut&n=6&uzun&oynanan=4&botbirinci&son=borclu&kadro=dayi&gece=${PROGRAM}`, ready: '.sonuc .gece-defteri', press: '.sonuc .dugme', root: '.gece-sonu' },
  { name: 'end, shared places', url: `mock=masa&n=5&uzun&kadro=dayi&esit&gecesonu&gece=zar,taht`, ready: '.gece-sonu', root: '.gece-sonu' },
];
/** Between "Masadan kalk" and a tile, a plan, "Hazır" or "Vazgeç". */
const APART = 24;

/** Runs in the page. */
function measure(APART) {
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const called = (el) => (el?.getAttribute('aria-label') || el?.innerText?.trim().replace(/\s+/g, ' ') || el?.className?.baseVal || el?.className || el?.tagName || 'nothing').slice(0, 40);
  const overlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5;
  const wrong = [];
  const buttons = [...document.querySelectorAll('.oyun button')].filter((el) => seen(el) && !el.matches('.imlec'));
  for (const el of buttons) {
    const r = el.getBoundingClientRect();
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    // Scrolled out of its own list, it is not there to be tapped.
    let box = el.parentElement;
    while (box && getComputedStyle(box).overflowX === 'visible' && getComputedStyle(box).overflowY === 'visible') box = box.parentElement;
    const clip = box?.getBoundingClientRect();
    if (clip && !box.matches('.oyun, body, html') && (x < clip.left || x > clip.right || y < clip.top || y > clip.bottom)) continue;
    const top = document.elementFromPoint(x, y);
    if (top?.closest('button') !== el) wrong.push(`"${called(el)}" lies under "${called(top?.closest('button') ?? top)}"`);
  }
  const knobs = [...document.querySelectorAll('.araclar button')].filter(seen);
  const bar = [...document.querySelectorAll('.yonerge, .benim-istakam')];
  for (const [i, a] of knobs.entries()) {
    const r = a.getBoundingClientRect();
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) wrong.push(`"${called(a)}" is partly outside`);
    for (const b of bar) if (overlap(r, b.getBoundingClientRect())) wrong.push(`"${called(a)}" lies on the bar`);
    for (const b of knobs.slice(i + 1)) if (overlap(r, b.getBoundingClientRect())) wrong.push(`"${called(a)}" and "${called(b)}" overlap`);
  }
  const leave = knobs.find((el) => el.getAttribute('aria-label') === 'Masadan kalk')?.getBoundingClientRect();
  if (!leave) wrong.push('no "Masadan kalk"');
  else for (const el of document.querySelectorAll('.oyun-alt .elim button, .planlar button, .hazir-dugme, .vazgec, .yudumla')) {
    const r = el.getBoundingClientRect();
    const gap = Math.hypot(Math.max(0, r.left - leave.right, leave.left - r.right), Math.max(0, r.top - leave.bottom, leave.top - r.bottom));
    if (gap < APART) wrong.push(`"Masadan kalk" is ${Math.round(gap)} px from "${called(el)}"`);
  }
  return { wrong, knobs: knobs.length, buttons: buttons.length, board: Math.round(document.querySelector('.oyun-alt').getBoundingClientRect().top) };
}

/** Runs in the page: every button in `root`, brought to the middle of the window first. */
function measureRoom(root) {
  const called = (el) => (el?.getAttribute('aria-label') || el?.innerText?.trim().replace(/\s+/g, ' ') || el?.className?.baseVal || el?.className || el?.tagName || 'nothing').slice(0, 44);
  const wrong = [];
  const all = [...document.querySelectorAll(root)].flatMap((el) => [...el.querySelectorAll('button')]);
  if (!all.length) wrong.push(`no button in ${root}`);
  if (document.documentElement.scrollWidth > innerWidth) wrong.push('the page is wider than the window');
  // The table of the night: every row inside its page, and room for every name.
  const book = document.querySelector(root)?.querySelector('.gece-yaprak');
  const paper = book?.getBoundingClientRect();
  if (paper) for (const row of book.querySelectorAll('.gece-satir')) {
    const last = row.lastElementChild.getBoundingClientRect();
    if (last.right > paper.right || paper.right > innerWidth + 0.5) wrong.push('the table sticks out of its page');
    const name = row.querySelector('.gece-kim .isim');
    if (name && name.scrollWidth > name.clientWidth + 1 && name.clientWidth < 40) wrong.push(`only ${name.clientWidth} px for "${called(name)}"`);
  }
  for (const el of all) {
    if (!el.getBoundingClientRect().width) continue;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect();
    const parts = el.matches('.kaldir') ? [0.15, 0.5, 0.85] : [0.5];
    for (const [px, py] of parts.flatMap((a) => parts.map((b) => [a, b]))) {
      const top = document.elementFromPoint(r.left + r.width * px, r.top + r.height * py);
      if (top?.closest('button') === el) continue;
      wrong.push(`"${called(el)}" lies under "${called(top?.closest('button') ?? top)}" at ${px * 100} %, ${py * 100} %`);
      break;
    }
  }
  return { wrong, removable: document.querySelectorAll('.kaldir').length };
}

function browserPath() {
  const { env } = process;
  const found = [
    env.BROWSER,
    ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((d) => (env[d] ? [join(env[d], 'Google/Chrome/Application/chrome.exe'), join(env[d], 'Microsoft/Edge/Application/msedge.exe')] : [])),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge',
  ].find((p) => p && existsSync(p));
  if (!found) throw new Error('No Chrome, Edge or Chromium found. Name one with BROWSER=/path/to/it.');
  return found;
}
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

/** The few words of the DevTools protocol that are needed here. */
async function connect(profile) {
  const file = join(profile, 'DevToolsActivePort');
  for (let i = 0; !existsSync(file) || !readFileSync(file, 'utf8').includes('\n'); i++) {
    if (i > 300) throw new Error('The browser did not start.');
    await pause(100);
  }
  const [port, path] = readFileSync(file, 'utf8').split('\n');
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('No connection to the browser.')); });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    const job = waiting.get(msg.id);
    if (!job) return;
    waiting.delete(msg.id);
    if (msg.error) job.fail(new Error(msg.error.message)); else job.done(msg.result);
  };
  return (method, params = {}, sessionId) => new Promise((done, fail) => {
    waiting.set(++last, { done, fail });
    socket.send(JSON.stringify({ id: last, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

const profile = mkdtempSync(join(tmpdir(), 'layout-'));
let server;
let browser;
let failed = 0;
try {
  server = await createServer({ logLevel: 'silent', server: { port: 5199, strictPort: false, hmr: false, watch: null, proxy: {} } });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  browser = spawn(browserPath(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--mute-audio',
    ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank',
  ], { stdio: 'ignore' });
  const ask = await connect(profile);
  const { targetId } = await ask('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await ask('Target.attachToTarget', { targetId, flatten: true });
  const page = (method, params) => ask(method, params, sessionId);
  const run = async (expression) => {
    const { result, exceptionDetails } = await page('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const resize = async ([width, height]) => {
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await run('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 15))))');
  };
  await page('Page.enable');
  // Said once to everybody without a graphics card, and here nobody has one.
  await page('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('hizlandirma-notu', '1')` });
  if (shots) mkdirSync(shots, { recursive: true });

  if (!only || only === 'oda') for (const room of ROOMS) {
    await resize([1280, 800]);
    await page('Page.navigate', { url: `${base}?mock=masa&mod=barut&${room}&duz&kadro=ogretmen` });
    for (let i = 0; !await run('!!document.querySelector(".yuvarlak-masa")').catch(() => false); i++) {
      if (i > 600) throw new Error(`The room ${room} did not open.`);
      await pause(100);
    }
    await run(`document.head.insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }</style>')`);
    await pause(500);
    let bad = 0;
    let most = 0;
    for (const full of [false, true]) {
      // First with empty chairs, then with a bot on each.
      if (full) { await run(`[...document.querySelectorAll('.oda-alt .metin-dugme')].at(-1)?.click()`); await pause(700); }
      for (const size of ROOM_SIZES) {
        await resize(size);
        const got = await run(`(${measureRoom})('.oda')`);
        most = Math.max(most, got.removable);
        if (!got.wrong.length) continue;
        bad++;
        if (bad <= 4) console.log(`  ${size.join('×')}${full ? ', full' : ''}: ${got.wrong.slice(0, 2).join('; ')}${got.wrong.length > 2 ? ` and ${got.wrong.length - 2} more` : ''}`);
      }
      if (shots && full) for (const size of [[390, 844], [360, 640], [1024, 768]]) {
        await resize(size);
        await run('scrollTo(0, 0)');
        const { data } = await page('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(shots, `oda-${room.replace(/\W+/g, '-')}-${size.join('x')}.png`), Buffer.from(data, 'base64'));
      }
    }
    if (!most) { bad++; console.log('  no bot to remove'); }
    failed += bad;
    console.log(`${bad ? 'FAIL' : 'ok  '} waiting room ${room}: ${ROOM_SIZES.length * 2 - bad} of ${ROOM_SIZES.length * 2} sizes, up to ${most} bots`);
  }

  if (!only || only === 'gece') for (const state of NIGHTS.filter((s) => s.name.includes(option('state') ?? ''))) {
    const folder = option('shots');
    let bad = 0;
    for (const chat of [true, false]) {
      await resize([1280, 800]);
      await page('Page.navigate', { url: `${base}?${state.url}&duz` });
      for (let i = 0; !await run(`!!document.querySelector(${JSON.stringify(state.ready)})`).catch(() => false); i++) {
        if (i > 600) throw new Error(`${state.name} did not open.`);
        await pause(100);
      }
      await run(`document.head.insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }</style>')`);
      await run(`if (${chat} !== !localStorage.getItem('sohbet-kapali')) document.querySelector('.sohbet-kapat')?.click()`);
      await pause(300);
      if (state.press) await run(`document.querySelector(${JSON.stringify(state.press)}).click()`);
      await pause(state.game ? 1800 : 500);
      for (const size of ROOM_SIZES) {
        await resize(size);
        const got = await run(state.game ? `(${measure})(${APART})` : `(${measureRoom})(${JSON.stringify(state.root ?? '.oda')})`);
        if (!got.wrong.length) continue;
        bad++;
        if (bad <= 5) console.log(`  ${size.join('×')}${chat ? '' : ', chat folded'}: ${got.wrong.slice(0, 2).join('; ')}${got.wrong.length > 2 ? ` and ${got.wrong.length - 2} more` : ''}`);
      }
      if (folder && chat) for (const size of [[390, 844], [360, 640], [844, 390], [1024, 768], [1366, 768]]) {
        await resize(size);
        await pause(200);
        const { data } = await page('Page.captureScreenshot', { format: 'png' });
        writeFileSync(join(folder, `gece-${state.name.replace(/\W+/g, '-')}-${size.join('x')}.png`), Buffer.from(data, 'base64'));
      }
      await run('localStorage.clear()');
    }
    failed += bad;
    console.log(`${bad ? 'FAIL' : 'ok  '} night, ${state.name}: ${ROOM_SIZES.length * 2 - bad} of ${ROOM_SIZES.length * 2} sizes`);
  }

  for (const mode of MODES) for (const chat of [true, false]) {
    await resize([1280, 800]);
    // `duz` stands in for the 3D table, which brings the most buttons; bots bring the one for their voices.
    await page('Page.navigate', { url: `${base}?mock=oyun&mod=${mode}&n=4&tek&adlar&duz&durum=dolu&kadro=dayi,tekir` });
    for (let i = 0; !await run('!!document.querySelector(".oyun .araclar") && window.masa?.tableState.value === "ready"').catch(() => false); i++) {
      if (i > 600) throw new Error(`${mode} did not open.`);
      await pause(100);
    }
    // A piece in hand brings "Vazgeç"; no movement may still be on its way.
    await run(`(() => {
      document.head.insertAdjacentHTML('beforeend', '<style>*, *::before, *::after { animation: none !important; transition: none !important; }</style>');
      const v = masa.view.value;
      if (${chat} !== !localStorage.getItem('sohbet-kapali')) document.querySelector('.sohbet-kapat')?.click();
      masa.selected.value = v.pieces.find((p) => p.owner === 0 && p.type === 'P').id;
    })()`);
    await pause(1800);
    let bad = 0;
    let most = 0;
    for (const size of SIZES) {
      await resize(size);
      const got = await run(`(${measure})(${APART})`);
      most = Math.max(most, got.knobs);
      if (!got.wrong.length) continue;
      bad++;
      if (bad <= 6) console.log(`  ${size.join('×')}: ${got.wrong.slice(0, 3).join('; ')}${got.wrong.length > 3 ? ` and ${got.wrong.length - 3} more` : ''}`);
    }
    if (shots) for (const size of SCREENS) {
      await resize(size);
      const { data } = await page('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(shots, `${mode}-${chat ? 'sohbet' : 'yalin'}-${size.join('x')}.png`), Buffer.from(data, 'base64'));
    }
    failed += bad;
    console.log(`${bad ? 'FAIL' : 'ok  '} ${mode}, chat ${chat ? 'open' : 'folded'}: ${SIZES.length - bad} of ${SIZES.length} sizes, up to ${most} round buttons`);
    // The next page begins with the chat unfolded.
    await run('localStorage.clear()');
  }
} finally {
  browser?.kill();
  await server?.close();
  await pause(500);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* the browser may still hold a file */ }
}
process.exit(failed ? 1 : 0);
