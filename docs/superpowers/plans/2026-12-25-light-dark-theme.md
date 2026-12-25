# 白天 / 夜间显示模式切换 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为坦克大战页面增加可持久化的白天 / 夜间显示模式，切换按钮位于右上角顶栏，默认保持当前深色夜间主题。

**Architecture:** `<html data-theme="dark|light">` 驱动 CSS 变量色板；`<head>` 内联脚本在首屏渲染前恢复 `localStorage('tk-theme')`；`game.js` 负责切换、按钮状态同步与「清空记录」复位。`styles.css` 将硬编码颜色收敛为语义变量，并为 `html[data-theme="light"]` 提供暖纸色白天色板。

**Tech Stack:** 原生 HTML / CSS / JavaScript；Node.js 内置 `node:test` + 无头 Edge/Chrome（CDP，无第三方依赖）做主题行为回归。

**Spec:** `docs/superpowers/specs/2026-12-25-light-dark-theme-design.md`

## Global Constraints

- 零构建、零依赖，页面必须继续支持 `file://` 直接打开。
- 偏好键统一使用 `tk-theme`，值为 `light` 或 `dark`；所有 `localStorage` 读写包裹 `try/catch`。
- 未设置或值非法时默认 `dark`；Canvas 战场画面不改。
- 切换按钮必须位于页面右上角 `.top-actions` 内。
- 不自动提交 git；如需提交，作者必须为 `lucumt <lucumt@gmail.com>`，不得包含 Claude 署名或 Co-Authored-By。

## Review Focus

- 手动写入非法 `tk-theme`（如 `blue`）：页面应回退夜间模式，按钮文案正常。
- 保存浅色偏好后刷新：首屏不应先闪深色再变浅色（内联脚本需在样式表之前执行）。
- 战斗中点击「清空记录」：显示模式应立即恢复夜间，不打断当前关卡。
- 窄屏（390px）下新增按钮：顶部操作区应换行且页面无横向溢出。
- 浮层 / 面板 / 按钮 / 键帽 / Toast 在浅色下：不得残留深色硬编码背景或低对比文字。

---

### Task 1: 主题状态、右上角切换按钮与持久化

**Files:**
- Modify: `index.html`（`<html>` 属性、`<head>` 内联脚本、`.top-actions` 按钮、品牌 SVG 颜色变量）
- Modify: `game.js`（DOM 引用、主题函数、`clearAllHistory()`、`boot()`、点击监听）
- Create: `tests/theme.test.mjs`

**Interfaces:**
- Produces: `applyTheme(theme, persist)`、`toggleTheme()`、`syncThemeUI()`；`dom.themeBtn`、`dom.themeLabel`；DOM id `#themeBtn`、`#themeLabel`，图标类 `.theme-icon-sun` / `.theme-icon-moon`。
- Produces: 测试导出无（直接执行 `node --test tests/theme.test.mjs`）。

- [ ] **Step 1: 编写失败的浏览器测试 `tests/theme.test.mjs`**

用 `node:test`、`node:child_process`、`node:fs`、`node:os`、`node:path` 写无依赖 CDP 辅助函数：查找 Edge/Chrome（`BROWSER_PATH` 环境变量或常见安装路径），以 `--headless=new --remote-debugging-port=0 --user-data-dir=<tmp>` 启动，轮询 `DevToolsActivePort`，连接 `/json/list` 中 page 目标的 WebSocket，封装 `send(method, params)` 与 `evaluate(expression)`，导航到 `file:///.../index.html` 后轮询 `window.__tankDebug`。

覆盖断言：
1. 默认：`document.documentElement.dataset.theme === 'dark'`；`#themeBtn` 位于 `.top-actions`；`#themeLabel` 文案为「夜间模式」；`getComputedStyle(document.body).color` 为亮色（相对亮度 > 0.6）。
2. 点击 `#themeBtn`：`data-theme === 'light'`；`localStorage.getItem('tk-theme') === 'light'`；文案「白天模式」；body 文字色为暗色（相对亮度 < 0.15）。
3. 刷新 `Page.reload` 后仍为 `light` 和「白天模式」。
4. 点击 `#clearDataBtn`：恢复 `dark`、`localStorage.getItem('tk-theme') === null`、文案「夜间模式」、`#toast` 文案包含「显示模式」。
5. 写入非法值 `localStorage.setItem('tk-theme', 'blue')` 后刷新：回退 `dark`。
6. 390px 视口下 `document.documentElement.scrollWidth <= window.innerWidth`（测试内用 `Emulation.setDeviceMetricsOverride`，结束后清除）。
7. 品牌区、标题栏等不得出现未解析的主题变量（`#themeBtn` 计算样式 `display !== 'none'` 即可）。

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test tests/theme.test.mjs`
Expected: FAIL，`#themeBtn` 不存在或默认主题断言失败。

- [ ] **Step 3: 实现 HTML 与 JS**

`index.html`：
- `<html lang="zh-CN" data-theme="dark">`。
- 在 `<link rel="stylesheet">` 之前加入内联脚本：尝试读取 `localStorage.getItem('tk-theme')`，仅当值为 `'light'` 时设置 `document.documentElement.setAttribute('data-theme', 'light')`，异常忽略。
- `.top-actions` 内加入：
  ```html
  <button type="button" class="ghost-btn theme-btn" id="themeBtn" title="切换白天 / 夜间模式" aria-label="当前为夜间模式，点击切换到白天模式">
    <svg class="theme-icon theme-icon-sun" viewBox="0 0 16 16" aria-hidden="true" focusable="false">…太阳图标…</svg>
    <svg class="theme-icon theme-icon-moon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">…月亮图标…</svg>
    <span id="themeLabel">夜间模式</span>
  </button>
  ```
- 品牌 SVG 的 `stroke="#d99a3d"` 改为 `stroke="var(--brand-ring)"`，中心圆点 `fill="#d99a3d"` 改为 `fill="var(--brand-ring)"`。

`game.js`：
- 常量 `THEME_KEY = 'tk-theme'`，状态 `currentTheme = 'dark'`；`normalizeTheme(v)` 仅接受 `'light'` 返回 `'light'`，其余 `'dark'`。
- `applyTheme(theme, persist)`：写入 `currentTheme`、设置 `document.documentElement.dataset.theme`；`persist !== false` 时写 `tk-theme`；调用 `syncThemeUI()`。
- `syncThemeUI()`：更新 `#themeLabel` 为「白天模式 / 夜间模式」；更新 `#themeBtn` 的 `aria-label`（包含当前模式与切换动作）。
- `toggleTheme()`：在 `'light'` / `'dark'` 间切换并持久化。
- `dom` 增加 `themeBtn`、`themeLabel`；`boot()` 中读取并校验 `tk-theme`，调用 `applyTheme(stored, false)`，并绑定 `dom.themeBtn` 点击：`Sfx.unlock(); Sfx.ui(); toggleTheme(); dom.themeBtn.blur();`。
- `clearAllHistory()`：在 `clearStoredKeys()` 后调用 `applyTheme('dark', false)`；三处 toast 文案改为「已清空历史数据：难度、敌军数量、炮口步进、音效与显示模式已恢复默认」。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test tests/theme.test.mjs`
Expected: PASS（所有子测试通过）。

---

### Task 2: 浅色主题色板与样式语义变量

**Files:**
- Modify: `styles.css`
- Modify: `tests/theme.test.mjs`

**Interfaces:**
- Consumes: Task 1 的 `html[data-theme="light"]` 与 `#themeBtn`。
- Produces: `:root` 夜间语义变量与 `html[data-theme="light"]` 浅色覆盖；`.theme-btn` / `.theme-icon` 样式。

- [ ] **Step 1: 补充失败的样式测试**

在 `tests/theme.test.mjs` 增加：
- 表面亮度：解析 `getComputedStyle(el).backgroundImage + backgroundColor` 中所有 `rgb()/rgba()`，对 `.panel`、`.stage-frame`、`.briefing`、`.toast`、`#themeBtn` 计算平均相对亮度。夜间全部 < 0.35；白天全部 > 0.55。
- 文本对比度：读取 `:root` 上 `--paper`、`--paper-dim`、`--muted`、`--accent-text`、`--ok-text`、`--danger-text` 与 `--panel`，换算对比度：`--paper` ≥ 7，其余 ≥ 4.5（夜间与白天均需满足）。
- 模式图标：夜间 `.theme-icon-sun` 隐藏、`.theme-icon-moon` 显示；白天相反。
- `#themeBtn` 背景在夜间与白天不同（`backgroundImage` 或 `backgroundColor` 变化）。

Run: `node --test tests/theme.test.mjs`
Expected: FAIL，亮色表面亮度 / 对比度未达标。

- [ ] **Step 2: 定义夜间语义变量（保持现有外观）**

在 `:root` 保留原变量并新增（值与原硬编码一一对应）：
- 文字强调：`--accent-text:#f2b95c`、`--accent-line:rgba(242,185,92,0.6)`、`--accent-line-strong:rgba(242,185,92,0.7)`、`--accent-tint:rgba(217,154,61,0.07)`、`--ok-text:#97ab61`、`--danger-text:#ff8a5c`、`--danger-line:rgba(255,138,92,0.72)`、`--danger-tint:rgba(221,92,52,0.09)`、`--focus:#f2b95c`。
- 页面：`--page-glow-a`、`--page-glow-b`、`--page-bg-top:#13170f`、`--page-bg-bottom:#0e110c`、`--contour-line`、`--contour-line-2`、`--grain-opacity:0.055`、`--grain-blend:overlay`。
- 面板与按钮：`--surface-sunken`、`--surface-sunken-soft`、`--surface-sunken-faint`、`--panel-bg-1/2`、`--panel-inset`、`--panel-shadow`、`--hover-tint`、`--hover-tint-strong`、`--btn-bg-1/2`、`--btn-bg-hover-1/2`。
- 画框：`--frame-bg-1/2/3`、`--frame-border`、`--frame-shadow`、`--frame-rim`、`--frame-inset`、`--bolt-1/2/3`、`--bolt-shadow`。
- 浮层：`--overlay-bg-a/b`、`--overlay-bg-solid`、`--briefing-bg-1/2/3`、`--briefing-shadow`、`--briefing-inset`、`--title-shadow`、`--briefing-title-shadow`。
- 控件：`--key-bg-1/2`、`--key-border`、`--key-bottom`、`--key-inset`、`--step-bg-1/2`、`--step-border`、`--step-bottom`、`--active-btn-bg`、`--active-btn-border`、`--active-btn-color`、`--select-bg`、`--select-arrow`、`--bar-bg`、`--bar-border`、`--bar-inset`、`--bar-tick`、`--pip-bg`、`--pip-border`、`--pip-active-shadow`、`--life-dot-bg`、`--life-border`、`--unit-scout/medium/heavy`、`--toast-bg-1/2`、`--toast-shadow`、`--toast-inset`、`--brand-dark:#bb7d2b`、`--btn-dark:#c3842c`、`--diff-dark:#c4862d`、`--brand-ring:#d99a3d`。
- `:root` 加 `color-scheme: dark`。

- [ ] **Step 3: 用语义变量替换 `styles.css` 硬编码颜色**

逐块替换（不改布局数值）：
- `body` / `body::before` / `body::after` 使用页面变量。
- `.brand-kicker`、`.objective-label`、`.difficulty-chip b`、`.enemy-counter strong`、`.stamp`、`.turn-step select`、`.micro.is-warn`、`.aim-readout em`、`.brief-list li span`、`.result-stats strong.is-accent`、`.step-btn:hover`、`.auto-btn:hover`、`.kbd` 高亮边缘等「浅底/深底上的强调文字与边框」改用 `--accent-*`；`.difficulty-chip.is-easy b` / `.readout-top strong.is-ready` 用 `--ok-text`；`.difficulty-chip.is-hard b` / `.micro.is-danger` / `.stamp.is-danger` 用 `--danger-text`。
- 所有 `outline: 2px solid var(--ochre-hi)` 与 `.enemy-input:focus-visible` 的 `outline` 改为 `var(--focus)`。
- 浮层、面板、按钮、键帽、进度条、pips、生命点、roster 圆点、Toast、画框与螺栓按上述变量替换。
- `.auto-btn[aria-pressed="true"]` 改用 `--active-btn-bg / --active-btn-color / --active-btn-border`。
- 填充型控件（`.brand-mark`、`.tag`、`.btn`、`.diff-option[aria-checked]`、`.enemy-input`、`.kbd.is-down`、`.life-dot.is-filled`、进度条）继续使用 `--ochre` / `--ochre-hi` / `--ink`，但渐变第三色改用 `--brand-dark` / `--btn-dark` / `--diff-dark`。
- 添加主题按钮样式：`.theme-btn { display:inline-flex; align-items:center; gap:6px; }`，`.theme-icon { width:14px; height:14px; display:none; flex:none; }`；默认显示 `.theme-icon-moon`，`html[data-theme="light"]` 时显示 `.theme-icon-sun`。640px 媒体查询下保持可换行。

- [ ] **Step 4: 添加 `html[data-theme="light"]` 覆盖**

关键浅色值：
- `color-scheme: light`；`--panel:#f4eedf`、`--bg:#eee6d2`、`--paper:#29261a`、`--paper-dim:#4c4735`、`--muted:#665e4a`、`--ochre:#cf8c2b`、`--ochre-hi:#e6a848`、`--ember:#c24923`、`--ember-hi:#e06238`、`--olive:#7e934a`、`--ink:#1b180e`。
- `--line:rgba(52,44,26,0.16)`、`--line-strong:rgba(52,44,26,0.30)`。
- `--accent-text:#8a4f0d`、`--accent-line:rgba(138,79,13,0.55)`、`--accent-line-strong:rgba(138,79,13,0.72)`、`--accent-tint:rgba(207,140,43,0.12)`、`--ok-text:#4c6520`、`--danger-text:#a83615`、`--danger-line:rgba(168,54,21,0.65)`、`--danger-tint:rgba(194,73,35,0.10)`、`--focus:#8a4f0d`。
- 页面：`--page-bg-top:#f1ead9`、`--page-bg-bottom:#ddd3bb`、`--page-glow-a:rgba(207,140,43,0.16)`、`--page-glow-b:rgba(126,147,74,0.16)`、`--contour-line:rgba(79,68,42,0.08)`、`--contour-line-2:rgba(79,68,42,0.065)`、`--grain-opacity:0.035`、`--grain-blend:multiply`。
- 表面：`--surface-sunken:rgba(74,62,38,0.07)`、`--surface-sunken-soft:rgba(74,62,38,0.065)`、`--surface-sunken-faint:rgba(74,62,38,0.08)`、`--panel-bg-1:rgba(249,244,232,0.96)`、`--panel-bg-2:rgba(235,227,207,0.96)`、`--panel-inset:rgba(255,255,255,0.75)`、`--panel-shadow:rgba(71,57,32,0.32)`、`--hover-tint:rgba(70,56,30,0.06)`、`--hover-tint-strong:rgba(70,56,30,0.11)`、`--btn-bg-1:rgba(252,248,238,0.92)`、`--btn-bg-2:rgba(226,217,196,0.92)`、`--btn-bg-hover-1:rgba(255,252,243,0.98)`、`--btn-bg-hover-2:rgba(235,226,205,0.98)`。
- 画框：`--frame-bg-1:#cfc5a9`、`--frame-bg-2:#b3a889`、`--frame-bg-3:#92886c`、`--frame-border:#6f654d`、`--frame-shadow:rgba(73,58,33,0.42)`、`--frame-rim:rgba(59,48,27,0.45)`、`--frame-inset:rgba(255,255,255,0.4)`、`--bolt-1:#f5eedc`、`--bolt-2:#8a7f64`、`--bolt-3:#3a3425`、`--bolt-shadow:rgba(40,32,18,0.55)`。
- 浮层：`--overlay-bg-a:rgba(244,238,222,0.66)`、`--overlay-bg-b:rgba(220,211,188,0.9)`、`--overlay-bg-solid:rgba(229,221,201,0.95)`、`--briefing-bg-1:rgba(251,246,235,0.985)`、`--briefing-bg-2:rgba(244,237,220,0.99)`、`--briefing-bg-3:rgba(235,227,208,0.995)`、`--briefing-shadow:rgba(75,61,35,0.38)`、`--briefing-inset:rgba(255,255,255,0.8)`、`--title-shadow:rgba(138,79,13,0.16)`、`--briefing-title-shadow:rgba(138,79,13,0.14)`。
- 控件：`--key-bg-1:#fbf6e9`、`--key-bg-2:#e4dac1`、`--key-border:#a89a7b`、`--key-bottom:#7f7256`、`--key-inset:rgba(255,255,255,0.75)`、`--step-bg-1:#fbf6e9`、`--step-bg-2:#e4dac1`、`--step-border:#a89a7b`、`--step-bottom:#7f7256`、`--active-btn-bg:linear-gradient(180deg,#4a4a31,#2e2f1f)`、`--active-btn-border:#2e2f1f`、`--active-btn-color:#f7f1e2`、`--select-bg:#f7f1e2`、`--select-arrow:url("data:image/svg+xml,...stroke='%238a4f0d'...")`、`--bar-bg:rgba(84,70,43,0.16)`、`--bar-border:rgba(74,61,36,0.36)`、`--bar-inset:rgba(60,48,26,0.2)`、`--bar-tick:rgba(242,236,221,0.78)`、`--pip-bg:rgba(74,62,38,0.14)`、`--pip-border:rgba(74,62,38,0.2)`、`--pip-active-shadow:rgba(41,38,26,0.25)`、`--life-dot-bg:rgba(74,62,38,0.08)`、`--life-border:#9c6218`、`--unit-scout:#5f7884`、`--unit-medium:#8c7758`、`--unit-heavy:#c94924`、`--toast-bg-1:rgba(252,247,236,0.98)`、`--toast-bg-2:rgba(238,230,211,0.98)`、`--toast-shadow:rgba(70,55,30,0.34)`、`--toast-inset:rgba(255,255,255,0.8)`、`--brand-dark:#b2711c`、`--btn-dark:#b2711c`、`--diff-dark:#b2711c`、`--brand-ring:#6b3b0b`。

- [ ] **Step 5: 运行测试**

Run: `node --test tests/theme.test.mjs`
Expected: PASS（表面亮度、对比度、图标显隐、按钮背景变化全部通过）。

- [ ] **Step 6: 截图目视检查**

用无头浏览器分别截取 1440×900 夜间/白天、390×844 白天，以及首页简报浮层与进入战斗后的画面；确认无残留深色块、无低对比文字、无横向溢出。

---

### Task 3: 文档同步

**Files:**
- Modify: `README.md`、`README.en.md`、`ARCHITECTURE.zh-CN.md`、`ARCHITECTURE.md`

**Interfaces:**
- 无代码接口；仅文档事实同步。

- [ ] **Step 1: 更新中英文 README**

- 本地数据表增加 `tk-theme`：显示模式（`dark` / `light`，默认夜间）。
- 「清空记录」说明补充显示模式恢复为夜间模式、提示文案包含显示模式。
- 若有特性/操作说明处，补充右上角「白天模式 / 夜间模式」切换按钮。

- [ ] **Step 2: 更新中英文 ARCHITECTURE**

- 视觉语言章节补充浅色白天主题色板与 `html[data-theme="light"]` 变量覆盖。
- 顶栏清单补充主题切换按钮。
- 存储模型表增加 `tk-theme`，启动恢复顺序、`clearAllHistory()` 说明与代码块同步。
- 保持中英文内容一致。

- [ ] **Step 3: 最终验证**

Run: `node --test tests/theme.test.mjs`
Expected: PASS。
检查 `git diff --stat` 与 `git status`，确认没有无关文件或构建产物。
