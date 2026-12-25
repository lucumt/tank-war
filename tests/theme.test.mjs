import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PAGE_URL = pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function findBrowser() {
  const candidates = [
    process.env.BROWSER_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

function parseRgb(color) {
  const m = String(color).match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/);
  if (!m) throw new Error('无法解析颜色: ' + color);
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function luminance(color) {
  const [r, g, b] = parseRgb(color).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function parseCssColor(value) {
  const s = String(value).trim();
  const hex = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  return parseRgb(s);
}

function contrastRatio(fg, bg) {
  const toLum = (color) => {
    const [r, g, b] = parseCssColor(color);
    return luminance(`rgb(${r}, ${g}, ${b})`);
  };
  const a = toLum(fg);
  const b = toLum(bg);
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}

function averageCssLuminance(cssText) {
  const colors = [...String(cssText).matchAll(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/g)]
    .filter((m) => m[4] === undefined || Number(m[4]) > 0);
  if (!colors.length) throw new Error('未找到背景颜色: ' + cssText);
  const sum = colors.reduce((acc, m) => acc + luminance(`rgb(${m[1]}, ${m[2]}, ${m[3]})`), 0);
  return sum / colors.length;
}

const SURFACES = {
  panel: '.panel',
  frame: '.stage-frame',
  briefing: '.briefing',
  toast: '.toast',
  themeBtn: '#themeBtn'
};

async function readSurfaceBackgrounds(browser) {
  return browser.evaluate(`(() => {
    const out = {};
    const selectors = ${JSON.stringify(SURFACES)};
    for (const key of Object.keys(selectors)) {
      const el = document.querySelector(selectors[key]);
      if (!el) return { missing: selectors[key] };
      const cs = getComputedStyle(el);
      out[key] = cs.backgroundImage + ' ' + cs.backgroundColor;
    }
    return out;
  })()`);
}

async function readThemeVars(browser) {
  const names = ['--paper', '--paper-dim', '--muted', '--accent-text', '--ok-text', '--danger-text', '--panel', '--ink', '--ochre'];
  return browser.evaluate(`(() => {
    const cs = getComputedStyle(document.documentElement);
    const out = {};
    for (const name of ${JSON.stringify(names)}) out[name] = cs.getPropertyValue(name).trim();
    return out;
  })()`);
}

function assertContrast(vars, themeName) {
  const pairs = [
    ['--paper', '--panel', 7],
    ['--paper-dim', '--panel', 4.5],
    ['--muted', '--panel', 4.5],
    ['--accent-text', '--panel', 4.5],
    ['--ok-text', '--panel', 4.5],
    ['--danger-text', '--panel', 4.5],
    ['--ink', '--ochre', 4.5]
  ];
  for (const [fg, bg, min] of pairs) {
    const ratio = contrastRatio(vars[fg], vars[bg]);
    assert.ok(ratio >= min, `${themeName} ${fg}(${vars[fg]}) 对 ${bg}(${vars[bg]}) 对比度 ${ratio.toFixed(2)} < ${min}`);
  }
}

async function launchBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error('未找到 Edge / Chrome，可通过 BROWSER_PATH 指定浏览器路径');

  const userDataDir = mkdtempSync(path.join(tmpdir(), 'tank-war-theme-'));
  const child = spawn(exe, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (chunk) => { stderr += chunk; });

  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  let port = 0;
  for (let i = 0; i < 150; i++) {
    if (child.exitCode !== null) throw new Error('浏览器启动失败: ' + stderr);
    if (existsSync(portFile)) {
      const lines = readFileSync(portFile, 'utf8').trim().split(/\r?\n/);
      if (lines[0] && lines[1]) {
        port = Number(lines[0]);
        break;
      }
    }
    await delay(100);
  }
  if (!port) throw new Error('等待浏览器调试端口超时: ' + stderr);

  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((t) => t.type === 'page');
  if (!target) throw new Error('未找到可调试的页面目标');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (!msg.id || !pending.has(msg.id)) return;
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  });

  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) {
      throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    }
    return r.result.value;
  };
  const safeEval = async (expression) => {
    try { return await evaluate(expression); } catch { return undefined; }
  };

  await send('Page.enable');
  await send('Runtime.enable');

  async function setViewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', {
      width, height, deviceScaleFactor: 1, mobile: width < 600
    });
  }

  async function pressKey(code, key, windowsVirtualKeyCode, text) {
    const opts = { code, key, windowsVirtualKeyCode, nativeVirtualKeyCode: windowsVirtualKeyCode };
    if (text) await send('Input.dispatchKeyEvent', { type: 'keyDown', text, unmodifiedText: text, ...opts });
    else await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...opts });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...opts });
    await delay(60);
  }

  async function waitForApp(needNewDoc) {
    for (let i = 0; i < 120; i++) {
      const fresh = needNewDoc ? 'window.__beforeReloadMarker === undefined' : 'true';
      const ok = await safeEval(`(${fresh}) && !!window.__tankDebug && !!document.getElementById('soundBtn')`);
      if (ok) return;
      if (i === 119) throw new Error('等待页面就绪超时');
      await delay(100);
    }
  }

  async function navigate() {
    await send('Page.navigate', { url: PAGE_URL });
    await waitForApp(false);
    await delay(80);
  }

  async function reload() {
    await evaluate('window.__beforeReloadMarker = 1; true');
    await send('Page.reload', { ignoreCache: true });
    await waitForApp(true);
    await delay(80);
  }

  async function reset() {
    await evaluate('localStorage.clear(); true');
    await reload();
  }

  async function close() {
    try { ws.close(); } catch { /* 忽略 */ }
    try {
      if (child.exitCode === null) {
        child.kill();
        await Promise.race([
          new Promise((resolve) => child.once('exit', resolve)),
          delay(2000)
        ]);
      }
    } catch { /* 忽略 */ }
    try { rmSync(userDataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch { /* 忽略 */ }
  }

  await setViewport(1440, 900);
  return { send, evaluate, safeEval, navigate, reload, reset, setViewport, pressKey, close };
}

test('白天 / 夜间模式切换', async (t) => {
  const browser = await launchBrowser();
  try {
    await t.test('默认显示夜间模式，切换按钮位于右上角顶栏', async () => {
      await browser.navigate();
      await browser.reset();
      const info = await browser.evaluate(`(() => {
        const btn = document.getElementById('themeBtn');
        const label = document.getElementById('themeLabel');
        const rect = btn ? btn.getBoundingClientRect() : null;
        return {
          theme: document.documentElement.dataset.theme,
          inTopActions: !!(btn && btn.closest('.top-actions')),
          label: label ? label.textContent.trim() : null,
          display: btn ? getComputedStyle(btn).display : null,
          bodyColor: getComputedStyle(document.body).color,
          rect: rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null,
          viewportW: window.innerWidth
        };
      })()`);
      assert.equal(info.theme, 'dark');
      assert.equal(info.inTopActions, true);
      assert.equal(info.label, '夜间模式');
      assert.notEqual(info.display, 'none');
      assert.ok(luminance(info.bodyColor) > 0.6, '夜间正文应为亮色');
      assert.ok(info.rect, '主题按钮应可见');
      assert.ok(info.rect.left > info.viewportW / 2, '主题按钮应位于页面右侧');
      assert.ok(info.rect.top < 120, '主题按钮应位于页面顶部');
    });

    await t.test('点击切换按钮进入白天模式并保存偏好', async () => {
      await browser.reset();
      const info = await browser.evaluate(`(() => {
        document.getElementById('themeBtn').click();
        const label = document.getElementById('themeLabel');
        return {
          theme: document.documentElement.dataset.theme,
          stored: localStorage.getItem('tk-theme'),
          label: label ? label.textContent.trim() : null,
          bodyColor: getComputedStyle(document.body).color
        };
      })()`);
      assert.equal(info.theme, 'light');
      assert.equal(info.stored, 'light');
      assert.equal(info.label, '白天模式');
      assert.ok(luminance(info.bodyColor) < 0.15, '白天正文应为深色');
    });

    await t.test('刷新后保持白天模式', async () => {
      await browser.evaluate(`localStorage.setItem('tk-theme', 'light'); true`);
      await browser.reload();
      const info = await browser.evaluate(`({
        theme: document.documentElement.dataset.theme,
        label: document.getElementById('themeLabel').textContent.trim()
      })`);
      assert.equal(info.theme, 'light');
      assert.equal(info.label, '白天模式');
    });

    await t.test('清空记录后恢复夜间模式并清理偏好', async () => {
      await browser.evaluate(`localStorage.setItem('tk-theme', 'light'); true`);
      await browser.reload();
      const info = await browser.evaluate(`(() => {
        document.getElementById('clearDataBtn').click();
        return {
          theme: document.documentElement.dataset.theme,
          stored: localStorage.getItem('tk-theme'),
          label: document.getElementById('themeLabel').textContent.trim(),
          toast: document.getElementById('toast').textContent
        };
      })()`);
      assert.equal(info.theme, 'dark');
      assert.equal(info.stored, null);
      assert.equal(info.label, '夜间模式');
      assert.match(info.toast, /显示模式/);
    });

    await t.test('非法主题值回退为夜间模式', async () => {
      await browser.evaluate(`localStorage.setItem('tk-theme', 'blue'); true`);
      await browser.reload();
      const info = await browser.evaluate(`({
        theme: document.documentElement.dataset.theme,
        label: document.getElementById('themeLabel').textContent.trim()
      })`);
      assert.equal(info.theme, 'dark');
      assert.equal(info.label, '夜间模式');
    });

    await t.test('战斗中清空记录立即恢复夜间且不打断战斗', async () => {
      await browser.reset();
      await browser.evaluate(`document.querySelector('.overlay [data-action="start"]').click(); true`);
      let state = '';
      for (let i = 0; i < 40; i++) {
        state = await browser.evaluate(`window.__tankDebug.snapshot().state`);
        if (state === 'playing') break;
        await delay(50);
      }
      assert.equal(state, 'playing');
      const info = await browser.evaluate(`(() => {
        document.getElementById('themeBtn').click();
        const before = document.documentElement.dataset.theme;
        document.getElementById('clearDataBtn').click();
        return {
          before,
          theme: document.documentElement.dataset.theme,
          stored: localStorage.getItem('tk-theme'),
          label: document.getElementById('themeLabel').textContent.trim(),
          toast: document.getElementById('toast').textContent,
          state: window.__tankDebug.snapshot().state
        };
      })()`);
      assert.equal(info.before, 'light');
      assert.equal(info.theme, 'dark');
      assert.equal(info.stored, null);
      assert.equal(info.label, '夜间模式');
      assert.match(info.toast, /显示模式/);
      assert.match(info.toast, /当前战斗不受影响/);
      assert.equal(info.state, 'playing');
    });

    await t.test('键盘聚焦切换按钮时 Enter / Space 正常切换且不误触开始战斗', async () => {
      await browser.reset();
      await browser.evaluate(`document.getElementById('themeBtn').focus(); true`);

      await browser.pressKey('Enter', 'Enter', 13, '\r');
      const afterEnter = await browser.evaluate(`({
        theme: document.documentElement.dataset.theme,
        activeId: document.activeElement ? document.activeElement.id : '',
        state: window.__tankDebug.snapshot().state
      })`);
      assert.equal(afterEnter.state, 'menu', '在主题按钮上按 Enter 不应开始战斗');
      assert.equal(afterEnter.theme, 'light', '按 Enter 应切换主题');
      assert.equal(afterEnter.activeId, 'themeBtn', '键盘激活后应保留焦点');

      await browser.pressKey('Space', ' ', 32, ' ');
      const afterSpace = await browser.evaluate(`({
        theme: document.documentElement.dataset.theme,
        activeId: document.activeElement ? document.activeElement.id : '',
        state: window.__tankDebug.snapshot().state
      })`);
      assert.equal(afterSpace.state, 'menu', '在主题按钮上按 Space 不应开始战斗');
      assert.equal(afterSpace.theme, 'dark', '按 Space 应切换主题');
      assert.equal(afterSpace.activeId, 'themeBtn', '键盘激活后应保留焦点');
    });

    await t.test('窄屏下顶部按钮不造成横向溢出', async () => {
      await browser.setViewport(390, 844);
      await browser.reset();
      const info = await browser.evaluate(`(() => {
        const btn = document.getElementById('themeBtn');
        const rect = btn ? btn.getBoundingClientRect() : null;
        return {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          rect: rect ? { left: rect.left, right: rect.right } : null
        };
      })()`);
      assert.ok(info.scrollWidth <= info.innerWidth, `页面横向溢出: ${info.scrollWidth} > ${info.innerWidth}`);
      assert.ok(info.rect && info.rect.left >= 0 && info.rect.right <= info.innerWidth, '窄屏下主题按钮应在视口内');
      await browser.setViewport(1440, 900);
    });

    await t.test('模式图标与切换按钮背景随主题变化', async () => {
      await browser.reset();
      const readIcons = `(() => {
        const btn = document.getElementById('themeBtn');
        const cs = getComputedStyle(btn);
        return {
          theme: document.documentElement.dataset.theme,
          sun: getComputedStyle(document.querySelector('.theme-icon-sun')).display,
          moon: getComputedStyle(document.querySelector('.theme-icon-moon')).display,
          bg: cs.backgroundImage + '|' + cs.backgroundColor
        };
      })()`;
      const dark = await browser.evaluate(readIcons);
      assert.equal(dark.theme, 'dark');
      assert.equal(dark.sun, 'none', '夜间模式应隐藏太阳图标');
      assert.notEqual(dark.moon, 'none', '夜间模式应显示月亮图标');
      const light = await browser.evaluate(`(() => { document.getElementById('themeBtn').click(); return ${readIcons}; })()`);
      assert.equal(light.theme, 'light');
      assert.notEqual(light.sun, 'none', '白天模式应显示太阳图标');
      assert.equal(light.moon, 'none', '白天模式应隐藏月亮图标');
      assert.notEqual(dark.bg, light.bg, '切换按钮背景应随主题变化');
    });

    await t.test('夜间与白天表面明暗符合主题语义', async () => {
      await browser.reset();
      const darkBg = await readSurfaceBackgrounds(browser);
      assert.ok(!darkBg.missing, '缺少表面元素: ' + darkBg.missing);
      for (const key of Object.keys(SURFACES)) {
        const l = averageCssLuminance(darkBg[key]);
        assert.ok(l < 0.35, `夜间 ${key} 表面过亮: ${l.toFixed(3)}`);
      }
      await browser.evaluate(`document.getElementById('themeBtn').click(); true`);
      const lightBg = await readSurfaceBackgrounds(browser);
      assert.ok(!lightBg.missing, '缺少表面元素: ' + lightBg.missing);
      for (const key of Object.keys(SURFACES)) {
        const l = averageCssLuminance(lightBg[key]);
        const min = key === 'frame' ? 0.35 : 0.6;
        assert.ok(l > min, `白天 ${key} 表面不够亮: ${l.toFixed(3)} (要求 > ${min})`);
      }
    });

    await t.test('夜间与白天文本对比度满足可读性', async () => {
      await browser.reset();
      assertContrast(await readThemeVars(browser), '夜间');
      await browser.evaluate(`document.getElementById('themeBtn').click(); true`);
      assertContrast(await readThemeVars(browser), '白天');
    });
  } finally {
    await browser.close();
  }
});
