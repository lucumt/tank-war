# 坦克大战 · 装甲突击 — 架构设计文档

> 文档版本：1.0  
> 对应代码：`index.html`（209 行）、`styles.css`（1816 行）、`game.js`（4993 行）、`favicon.ico`  
> 项目仓库：<https://github.com/lucumt/tank-war>  
> 语言：[English](./ARCHITECTURE.md) | 简体中文

---

## 1. 概述

### 1.1 项目目标

用纯 HTML、CSS 与原生 JavaScript 实现一个可直接双击 `index.html` 离线运行的俯视角坦克对战游戏，同时满足以下体验目标：

- 有代入感的战场表现：带细节的坦克、可破坏砖墙、钢板、动态水面、灌木、尘土、弹坑、车辙与爆炸残骸。
- 完整可玩的循环：三关战役、三类敌军、三档难度、补给式车组复活、暂停与结算。
- 键盘操作明确：`WASD` 驾驶车体；方向键以可调步进（10°–45°）旋转炮口；`Q / E` 连续微调到任意角度；`Enter` 开火。
- 实时合成音效与音乐：主炮、敌方开火、命中装甲、跳弹、砖墙、爆炸、装填、行驶时的引擎与履带声、战斗全程持续播放的背景音乐，以及胜负提示音全部由 Web Audio API 生成。
- 可配置：简单 / 中等 / 困难三档难度、每关敌军数量手工设置（1–30 或自动）、炮口步进可选。
- 可维护与可验证：集中式配置、清晰分层，以及供自动化测试使用的调试接口。

### 1.2 关键约束与设计取舍

| 约束 | 架构决策 |
| --- | --- |
| 必须本地双击即可运行，不经构建工具 | 单页静态资源；`game.js` 采用经典脚本 + IIFE，不使用 ES Module（`file://` 下模块脚本受 CORS 限制）；所有关卡、数值、美术参数内嵌于代码，不 `fetch` 外部 JSON |
| 零第三方依赖、离线可用 | 不引入引擎、字体或图片；字体仅用系统字体栈；所有贴图、地面、图标由 Canvas / 内联 SVG 程序化生成；运行游戏无需 Node.js / npm 等任何环境，仅运行 `tests/theme.test.mjs` 单元测试时需要 Node.js 22+ 与本机 Edge / Chrome |
| 战场表现要“切合实际” | 逻辑坐标 960×600，40px 瓦片；坦克车体、炮塔、履带独立绘制；多层粒子与持久化地面刻痕 |
| 操作要求多轮演进 | 炮口采用“目标角度 `aimTarget` + 即时同步的 `turretAngle`”，方向键离散步进与 `Q/E` 连续微调解耦；步进角度可在运行中切换 |
| 敌军不能重叠 | 车体按包围圆做实体碰撞：移动时检测其它坦克，寻路时预判占位换道，卡死时短暂避让，另有两轮安全分离兜底 |
| 不同难度差异明显 | 每关拥有三套独立的 `map` 与 `comp` 变体；难度再通过倍率叠加到敌军属性、节奏、车组与得分 |
| 自动化验证 | 暴露 `window.__tankDebug`，支持瞬移、生成敌军、同步步进模拟、重叠审计与运行状态快照 |

---

## 2. 总体架构

### 2.1 分层视图

```
┌────────────────────────────────────────────────────────────────────────────┐
│                              Browser Runtime                               │
│                                                                            │
│  index.html（语义骨架 / HUD / 浮层容器 / toast / 图标链接）                  │
│      ▲                              │ DOM 事件                              │
│      │ 文本与样式刷新                ▼                                        │
│  styles.css（设计令牌 / 布局 / 动画 / 响应式）                               │
│      ▲                                                                     │
│      │ 类名切换、宽度百分比                                                  │
│  ┌───┴──────────────────────────── game.js（单 IIFE 闭包）─────────────────┐ │
│  │                                                                        │ │
│  │  输入层      onKeyDown / onKeyUp / keyVisuals / fireLocked             │ │
│  │      │                                                                 │ │
│  │      ▼                                                                 │ │
│  │  状态机 & 主循环  frame() → update(dt) / updateAmbient(dt) → render()  │ │
│  │      │                                                                 │ │
│  │      ├─► 规则与实体层                                                  │ │
│  │      │     updatePlayer / updateEnemy / updateSpawner /                │ │
│  │      │     separateTanks / updateBullets / hitTile / damage* / kill*   │ │
│  │      │                                                                 │ │
│  │      ├─► 空间与导航层                                                  │ │
│  │      │     collidesAt / moveTankFree / tankOverlapAt /                 │ │
│  │      │     computeFlow（半格 BFS）/ navDirectionFor / lineOfSight       │ │
│  │      │                                                                 │ │
│  │      ├─► 渲染层                                                        │ │
│  │      │     buildGround / 预渲染贴图 / drawTank / drawWater /            │ │
│  │      │     drawAimGuide / drawBullets / drawParticles / render         │ │
│  │      │                                                                 │ │
│  │      ├─► 配置与数据层                                                  │ │
│  │      │     LEVELS / ENEMY_SPECS / DIFFICULTIES / ART / 常量            │ │
│  │      │                                                                 │ │
│  │      ├─► UI 与持久化层                                                 │ │
│  │      │     updateHUD / 浮层 render*Overlay / setDifficulty /            │ │
│  │      │     enemyCountOverride / setTurnStep / clearAllHistory           │ │
│  │      │                                                                 │ │
│  │      ├─► 音效引擎 Sfx（Web Audio 合成，独立闭包）                       │ │
│  │      └─► 调试接口 window.__tankDebug                                   │ │
│  └────────────────────────────────────────────────────────────────────────┘ │
│              │                                   │                         │
│              ▼                                   ▼                         │
│      Canvas 2D（两个离屏画布 + 主画布）      localStorage（tk-* 偏好）        │
└────────────────────────────────────────────────────────────────────────────┘
```

### 2.2 文件职责

| 文件 | 职责 | 不负责 |
| --- | --- | --- |
| `index.html` | 顶栏（状态、白天 / 夜间切换、清空记录、音效、暂停、GitHub 图标）、首屏主题恢复脚本、战场框架、Canvas、HUD 面板、键位提示、toast、浮层挂载点 `#overlay` | 游戏规则、Canvas 绘制 |
| `styles.css` | 设计令牌、夜间 / 白天双主题变量与覆盖、响应式断点、按键高亮、受伤红晕、toast、浮层与表单控件样式 | 游戏逻辑 |
| `game.js` | 全部运行时逻辑：配置、状态机、主题切换、输入、物理、AI、渲染、音效、HUD 同步、持久化、调试接口 | 资源加载、网络请求 |
| `tests/theme.test.mjs` | 主题切换回归测试：默认模式、按钮位置、偏好持久化、清空记录、非法值回退、窄屏溢出、表面明暗与文本对比度 | 游戏逻辑实现 |
| `favicon.ico` | 内嵌 16 / 32 / 48 像素 PNG 的 ICO 图标，与品牌坦克剪影一致 | — |
| `deepseek.svg` | README 顶部声明中展示的 DeepSeek 图标 | — |
| `tank-war-page.png` | README 中展示的游戏画面截图 | — |
| `README.md` / `README.en.md` | 面向玩家的运行、操作、架构概览与功能说明（中文 / 英文） | 内部架构细节 |
| `ARCHITECTURE.md` / `ARCHITECTURE.zh-CN.md` | 本文档：实现原理、模块边界与设计决策（英文 / 中文） | — |

### 2.3 为什么全部逻辑放在一个 IIFE 中

- `file://` 下没有打包器时，多文件模块需要小心全局命名冲突；IIFE 让所有状态、函数处于闭包私有作用域，仅向外暴露 `window.__tankDebug`。
- 配置、规则、渲染与音效共享同一份世界模型，避免跨模块同步成本。
- 代码按编号分节（1–18），每节边界清晰，下表给出对应关系。

| 节 | 内容 | 核心标识 |
| --- | --- | --- |
| 1 | 基础常量与工具 | `WORLD_W/H`、`TILE`、`NAV*`、`clamp`、`normAngle`、`mulberry32` |
| 2 | 关卡、坦克参数与美术配置 | `LEVELS`、`ENEMY_SPECS`、`DIFFICULTIES`、`ART`、`TURN_STEP_*` |
| 3 | 音效与音乐引擎 | `Sfx`（`fire`、`hit`、`steel`、`brick`、`explosion`、`setEngine`、`startMusic`、`stopMusic` 等） |
| 4 | DOM 引用 | `dom.*` |
| 5 | 预渲染贴图与地面 | `buildBrick`、`buildSteel`、`buildBush`、`buildGround`、`initSprites` |
| 6 | 游戏状态 | `state`、`grid`、`player`、`enemies`、`bullets`、`particles`、偏好变量 |
| 7 | 地图 / 碰撞 / 寻路 | `collidesAt`、`moveTankFree`、`computeFlow`、`navDirectionFor` |
| 8 | 粒子与特效 | `addParticle`、`explosion`、`stampWreck`、`stampTracks`、`updateParticles` |
| 9 | 玩家 | `createPlayer`、`updatePlayer`、`firePlayer`、`respawnPlayer`、`destroyPlayer` |
| 10 | 敌方坦克 | `spawnEnemy`、`updateSpawner`、`updateEnemy`、`enemyFire`、`separateTanks` |
| 11 | 炮弹与伤害 | `updateBullets`、`hitTile`、`damageEnemy`、`killEnemy`、`damagePlayer` |
| 12 | 关卡流程 | `loadLevel`、`startGame`、`nextLevel`、`goMenu`、`pauseGame`、`resumeGame`、`stageClear`、`triggerGameOver` |
| 13 | 主更新循环 | `update`、`updateAmbient`、`decayShake` |
| 14 | 渲染 | `render`、`drawTank`、`drawWater`、`drawAimGuide`、`drawBullets`、`drawParticles` 等 |
| 15 | HUD 与浮层 | `updateHUD`、`renderMenuOverlay` 等、`clearAllHistory`、`setDifficulty`、`setEnemyCountOverride` |
| 16 | 输入 | `onKeyDown`、`onKeyUp`、`clearKeys`、`setKeyVisual` |
| 17 | 画布尺寸与启动 | `resizeCanvas`、`frame`、`boot` |
| 18 | 调试接口 | `window.__tankDebug` |

---

## 3. 数据模型与配置

### 3.1 世界坐标与基础常量

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `WORLD_W` / `WORLD_H` | 960 / 600 | 逻辑分辨率，与 CSS 比例一致（16:10） |
| `TILE` / `COLS` / `ROWS` | 40 / 24 / 15 | 瓦片地图尺寸 |
| `GS` | 2 | 地面与贴图离屏预渲染倍率（2×） |
| `NAV` / `NAV_COLS` / `NAV_ROWS` | 20 / 48 / 30 | 导航半格尺寸与数量 |
| `PLAYER_SPEED` | 128 px/s | 车体移动速度 |
| `FINE_TURN_SPEED` | 2.0 rad/s | `Q / E` 炮口连续微调角速度（约 115°/s） |
| `PLAYER_DAMAGE` / `PLAYER_BULLET_SPEED` | 40 / 560 | 玩家主炮伤害与弹速 |
| `PLAYER_RADIUS` | 25.5 px | 玩家车体碰撞半径，覆盖履带外廓 |
| `MAX_PLAYER_SHELLS` | 3 | 玩家同屏存活炮弹上限 |
| `MAX_PARTICLES` | 620 | 粒子上限，超出丢弃最旧者 |
| `TURN_STEP_OPTIONS` / `TURN_STEP_DEFAULT` | `[10,15,20,30,45]` / 30 | 方向键步进角度选项与默认值 |
| `ENEMY_COUNT_MIN/MAX` | 1 / 30 | 手工敌军数量范围 |

### 3.2 关卡配置 `LEVELS`

每个关卡对象包含共享字段与三套难度变体：

```js
{
  name: '前哨防线',
  start: { x: 480, y: 562 },          // 玩家出生点
  spawns: [ { x, y, angle }, ... ],    // 敌军出生点与初始朝向
  maxActive: 3,                        // 同屏敌军基数
  spawnInterval: 2.25,                 // 出兵间隔基数（秒）
  seed: 4101,                          // 程序化地面种子
  variants: {
    easy:   { map: [15 行 × 24 字符], comp: ['scout', ...] },
    normal: { map: [...], comp: [...] },
    hard:   { map: [...], comp: [...] }
  }
}
```

地图字符集：`.` 地面、`#` 砖墙（2 点耐久）、`S` 钢板（不可破坏）、`W` 水面（阻车不阻弹）、`B` 灌木（可通行、减速、挡视线、不挡弹）。

| 关卡 | 难度 | 敌军数（自动） | 障碍物总数 | 砖 / 钢 / 灌木 / 水 | 同屏上限 | 出生点 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 前哨防线 | 简单 / 中等 / 困难 | 4 / 6 / 8 | 42 / 60 / 90 | 24/0/18/0 · 28/12/20/0 · 48/16/26/0 | 2 / 3 / 4 | 3 个（上方） |
| 2 河谷通道 | 简单 / 中等 / 困难 | 6 / 8 / 11 | 34 / 56 / 86 | 12/4/4/14 · 28/4/8/16 · 58/4/8/16 | 2 / 3 / 4 | 3 个（上方） |
| 3 钢铁要塞 | 简单 / 中等 / 困难 | 7 / 10 / 13 | 46 / 76 / 108 | 26/4/8/8 · 32/24/8/12 · 58/26/8/16 | 3 / 4 / 5 | 4 个（上方 + 两侧） |

障碍物布局本身也随难度更换（例如困难第 2 关在桥头增加砖墙门柱，困难第 3 关扩展中央堡垒与侧翼），不是简单地把同一张图加减几格。

### 3.3 难度配置 `DIFFICULTIES`

| 字段 | 简单 | 中等 | 困难 | 作用 |
| --- | --- | --- | --- | --- |
| `lives` | 5 | 3 | 2 | 初始车组（命）数 |
| `playerReload` | 0.46 s | 0.52 s | 0.52 s | 玩家装填时间 |
| `scoreMult` | 0.8 | 1.0 | 1.5 | 击毁得分与通关奖励倍率 |
| `enemyHp` | 0.8 | 1.0 | 1.3 | 敌军生命倍率（四舍五入） |
| `enemyDamage` | 0.7 | 1.0 | 1.3 | 敌军炮弹伤害倍率 |
| `enemySpeed` | 0.86 | 1.0 | 1.1 | 敌军行驶速度倍率 |
| `enemyReload` | 1.35 | 1.0 | 0.78 | 敌军装填时间倍率（越大越慢） |
| `enemyBulletSpeed` | 0.88 | 1.0 | 1.1 | 敌军弹速倍率 |
| `enemyJitter` / `enemyWobble` | 1.35 / 1.4 | 1.0 / 1.0 | 0.7 / 0.7 | 散布与瞄准摆动倍率（越大越不准） |
| `spawnInterval` | 1.22 | 1.0 | 0.82 | 出兵间隔倍率 |
| `maxActiveDelta` | -1 | 0 | +1 | 同屏上限增量，最终 `max(2, 关卡基数 + delta)` |

所有倍率通过 `diffCfg()` 读取，`spawnEnemy()` 在生成每辆敌车时复制并缩放 `ENEMY_SPECS[kind]`，使同一辆敌车在整个生命周期内使用固定属性。

### 3.4 敌军基础参数 `ENEMY_SPECS`

| 类型 | 生命 | 速度 | 转身 / 炮塔转速 | 装填 | 伤害 | 弹速 | 基础分 | 碰撞半径 | 交战距离 `prefMin–prefMax` | 走位 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 轻型侦察坦克 `scout` | 40 | 96 | 5.4 / 2.5 rad/s | 1.50 s | 16 | 360 | 100 | 21.5 | 140–265 | 环绕走位 |
| 中型坦克 `medium` | 80 | 70 | 3.4 / 1.7 rad/s | 2.05 s | 22 | 400 | 150 | 25.5 | 130–255 | 环绕走位 |
| 重型坦克 `heavy` | 150 | 48 | 2.2 / 1.25 rad/s | 2.70 s | 30 | 420 | 250 | 28.0 | 105–235 | 原地压制 |

附加参数：`lead` 预判提前量系数（0.55 / 0.7 / 0.8）、`wobble` 周期性瞄准摆动幅度、`jitter` 每次开火的随机散布。

### 3.5 美术参数 `ART` 与实体绘制规格

`ART[kind]` 保存车体长宽、履带长度/宽度、炮塔半径、炮管长度/宽度、是否有炮口制退器与一套颜色令牌（基色、受光、背光、迷彩 A/B、金属、金属高光、识别色、描边、履带色）。玩家为橄榄绿 + 米白五角星；敌军为蓝灰 / 灰褐 / 炭黑 + 红色菱形标记，便于在沙土地形上区分阵营。

| 类型 | 车体（长×宽） | 履带（长×宽） | 炮塔半径 | 炮管长度 | 视觉外廓半长 / 半宽 | 碰撞半径 |
| --- | --- | --- | --- | --- | --- | --- |
| 玩家 / 中型 | 46 × 30 | 51 × 8.5 | 15.2 | 48 | 25.5 / 23.5 | 25.5 |
| 轻型 | 38 × 24 | 42 × 7 | 12.0 | 42 | 21 / 19 | 21.5 |
| 重型 | 54 × 36 | 60 × 10 | 18.2 | 56 | 30 / 28 | 28 |

碰撞半径按“略大于等于外侧履带半宽、接近视觉半长”取值，使车体中心永不重叠时，外观上也不会互相穿插。

### 3.6 运行时实体模型

| 实体 | 主要字段 |
| --- | --- |
| 地块 `grid[r][c]` | `null` 或 `{ type: 'brick', hp: 1..2, variant }` / `{ type:'steel', variant }` / `{ type:'water' }` / `{ type:'bush', variant }` |
| 玩家 | `isPlayer, kind:'player', x, y, radius, hp, maxHp, alive, hullAngle, moveAngle, turretAngle, aimTarget, reload, reloadMax, speed, invuln, flash, recoil, muzzleFlash, treadPhase, vx, vy, animMoving, trackAccum, dustTimer, smokeTimer, respawnTimer, hitCount, seed` |
| 敌军 | `kind, spec`（按难度缩放后的副本）、`x, y, radius, hp, maxHp, speed, hullAngle, moveAngle, turretAngle, reload, damage, bulletSpeed, spawnT, invuln, flash, recoil, muzzleFlash, treadPhase, alive, seed, strafeDir, strafeTimer, blockedTimer, followTimer, tankBlockTimer, avoidX/Y/Timer/Side, smokeTimer, dustTimer, hitCount` |
| 炮弹 | `x, y, vx, vy, owner('player'|'enemy'), damage, life, radius, dead, kind?` |
| 粒子 | `type`（`smoke / glow / ring / spark / debris / leaf / text`）、`x, y, vx, vy, life, maxLife, size, color, alpha, grow, drag, rot, vr, text, lineWidth, r0, r1` |
| 浮层 | `overlayAction`（主操作：`start / resume / next`）与 `#overlay` 内的 `data-action` 按钮（`start / restart / resume / next / menu`） |

所有运行时实体存于闭包变量，`grid`、`groundCanvas` 等按关卡加载时整体替换；不保留跨局隐藏引用。

---

## 4. 游戏循环与状态机

### 4.1 帧循环 `frame(ts)`

1. 计算 `dt = (ts - lastTs) / 1000`，非法值归零并钳制到 `≤ 0.05 s`，避免切后台或掉帧导致穿模/大跳。
2. `animTime += dt`（始终推进，用于水面、灌木、准星、护盾等环境动画）。
3. 分发：
   - `state === 'playing'` → `update(dt)` 完整模拟。
   - `state ∈ {stageclear, victory, gameover}` → `updateAmbient(dt)`，只继续粒子、震屏与瓦片闪光，让爆炸在结算浮层下自然消散。
   - `menu`、`paused` → 仅渲染（暂停时世界完全冻结）。
4. `render()` 绘制当前帧。
5. `requestAnimationFrame(frame)` 预约下一帧。

### 4.2 每帧更新顺序 `update(dt)`

```
playTime += dt
flowTimer -= dt；到期则 computeFlow()（BFS 距离场，每 0.22s 一次）
updateSpawner(dt)           // 出兵队列、同屏上限、出生点占用检查
updatePlayer(dt)            // 输入、移动、炮口、开火、装填、复活/结算计时
for e of enemies: updateEnemy(e, dt)   // AI、避让、移动、瞄准、开火
separateTanks()             // 两轮精确分离，消除出生/复活的残余重叠
updateBullets(dt)           // 子步进（每步 ≤ 6px）、瓦片/坦克/对撞检测
filter 死亡敌军
updateParticles(dt)         // 粒子与瓦片受击闪光寿命
decayShake(dt)              // 震屏衰减
Sfx.setEngine(...)          // 引擎与履带声随行驶状态变化
通关判定：spawnQueue 为空 && enemies 为空 && 玩家存活 && 无 pendingGameOver
updateHUD()
```

关键顺序设计：先处理移动与 AI，再做坦克分离，再推进炮弹；因此炮弹命中的是当帧调整后的坦克位置，`killEnemy()` 置 `alive = false` 后，在子弹循环结束后统一过滤。

### 4.3 状态机

```mermaid
stateDiagram-v2
    [*] --> menu
    menu --> playing: startGame() / Enter / 开始战斗
    playing --> paused: P / Esc / 暂停按钮 / blur / visibilitychange
    paused --> playing: P / Esc / Enter / 继续战斗
    paused --> playing: 重新开始 restart
    playing --> stageclear: 敌军清空且非最后一关
    stageclear --> playing: nextLevel() / Enter / 进入下一关
    playing --> victory: 最后一关敌军清空
    victory --> playing: 再战一场 startGame()
    victory --> menu: 更换难度 goMenu()
    playing --> gameover: 车组耗尽后 pendingGameOver 倒计时结束
    gameover --> playing: 再战一次 startGame()
    gameover --> menu: 返回首页 goMenu()
```

| 状态 | 含义 | 进入动作 | 可交互 |
| --- | --- | --- | --- |
| `menu` | 首页简报与难度 / 敌军数量选择，背景加载第 1 关预览 | `loadLevel(0)` + `renderMenuOverlay()` | 难度、敌军数量、炮口步进、开始、清空、静音、GitHub |
| `playing` | 正常战斗 | 清空输入、隐藏浮层 | 全部游戏按键 + 顶栏 |
| `paused` | 战斗冻结，显示暂停简报 | `clearKeys()`、`Sfx.setEngine(0,false)`、`Sfx.setMusicDuck(0.55)` | 继续、重新开始、清空、静音 |
| `stageclear` | 非最后一关完成，显示本关奖励与下一关名称 | 结算奖励、播放通关音、清输入 | Enter / 进入下一关 |
| `victory` | 三关全部完成 | 奖励、播放胜利乐句、显示战役统计 | 再战一场、更换难度 |
| `gameover` | 车组耗尽 | 播放失败乐句、显示失败统计 | 再战一次、返回首页 |

状态切换细节：

- **暂停自动触发**：`window.blur` 与 `document.visibilitychange`（隐藏时）在 `playing` 下自动暂停，避免切窗时被击毁。
- **确认键防误触**：浮层打开时按 `Enter` 会执行主操作并置 `fireLocked = true`，直到 `keyup` 才解除，防止“按 Enter 开始 / 继续”后立刻打出一发。
- **阵亡计时**：玩家被击毁后 `alive = false`；若还有车组，`respawnTimer = 1.9s` 后满血复活并带 `2.8s` 无敌护盾；若车组归零，`pendingGameOver = 1.55s` 后进入 `gameover`。期间敌军继续行动但无法得分。
- **通关防御**：仅当 `state === 'playing' && !pendingGameOver && player.alive && spawnQueue.length === 0 && enemies.length === 0` 才触发 `stageClear()`，避免玩家阵亡与最后敌军同帧死亡时的状态冲突。
- **背景音乐**：战斗开始时启动，暂停与通关待机期间继续播放（降低音量闪避）；胜利、作战失败或返回首页时停止——详见 8.3。

---

## 5. 输入系统

### 5.1 事件模型

- 监听 `window` 的 `keydown / keyup`，使用物理键位 `event.code`（`KeyW`、`ArrowLeft`、`Enter` 等），不受输入法或大小写影响。
- 阻止方向键与 Enter 的浏览器默认行为（滚动、点击聚焦按钮），但焦点位于“敌军数量”输入框或“炮口步进”下拉框时按规则让出原生行为。
- `keydown` 的自动重复事件（`event.repeat`）直接忽略，因此长按方向键不会连续步进炮口。
- `keys` 集合记录按住中的键，键帽 UI 通过 `kbd[data-code]` 高亮；`clearKeys()` 在暂停、打开浮层、失焦时统一清空。

### 5.2 按键语义

| 按键 | 处理位置 | 语义 |
| --- | --- | --- |
| `W A S D` | `updatePlayer` 轮询 `keys` | 归一化移动向量；撞墙或坦克时按轴分别尝试，可贴墙滑动；斜向速度不叠加（归一化） |
| 炮塔旋转 | `updatePlayer` | `turretAngle = aimTarget`；车体朝向 `hullAngle` 单独以 10.5 rad/s 追踪 `moveAngle` |
| `← / ↑` | `onKeyDown` | `aimTarget = normAngle(aimTarget - turnStepDeg°)`，并立即同步 `turretAngle` |
| `→ / ↓` | `onKeyDown` | `aimTarget = normAngle(aimTarget + turnStepDeg°)`，并立即同步 `turretAngle` |
| `Q / E` | `updatePlayer` 轮询 `keys` | `aimTarget = normAngle(aimTarget ∓ FINE_TURN_SPEED * dt)`，按住连续微调；同时按下相互抵消 |
| `Enter` | `updatePlayer` 轮询 `keys` + `onKeyDown` | 装填完成且 `!fireLocked` 时开火，最多 3 发存活；装填中首次按下触发空仓声；按住可在每次装填完成后连发 |
| `P / Esc` | `onKeyDown` | `playing ⇄ paused` 切换 |
| `M` | `onKeyDown` | 切换静音并持久化 |
| 首页方向键 / `1 2 3` | `onKeyDown` 早部分支 | 切换难度；不写入 `keys`、不移动坦克、不旋转炮口 |

### 5.3 炮口瞄准模型

- **唯一角度源**：`player.aimTarget` 是逻辑瞄准角（屏幕坐标系弧度，`0` 指向右，`+π/2` 指向下，初始 `-π/2` 指向上）。按键 / 微调只修改它并同步到 `turretAngle`；`firePlayer()` 也以 `aimTarget` 计算弹道。
- **步进**：`turnStepDeg` 来自下拉框 `#turnStepSelect`（10/15/20/30/45，默认 30），改变时通过 `setTurnStep()` 更新标签 `#turnStepLabel`、控件与 `localStorage`；`normAngle()` 保证角度落在 `(-π, π]`，避免多圈累计误差。
- **任意角度**：`Q / E` 按增量积分，因此可以停在非整数角度；HUD 仍以“最近 8 方位名 + 精确度数”展示（例：`056°`）。
- **步进后继续微调**：45° 倍数与非 45° 角共用同一 `aimTarget`，方向键步进在任意角度上继续叠加，实现“离散步进 + 连续微调”共存。

### 5.4 焦点与冲突处理

| 焦点目标 | 处理 |
| --- | --- |
| `#enemyCountInput`（首页） | 数字、退格、方向键交还原生输入框，不触发难度热键；`Enter` 先调用 `commitEnemyInput()` 归一化（空值回到自动、越界钳制），再走浮层确认逻辑直接开始战斗；`Esc` 失焦 |
| `#turnStepSelect` | `onKeyDown` 直接返回，让原生下拉框处理键盘；`change` 事件调用 `setTurnStep()` 后主动 `blur()`，避免后续方向键被下拉框吞掉 |
| 浮层主按钮 | 打开浮层时自动聚焦，`Enter` 由全局处理器统一接管并 `preventDefault`，不会同时触发按钮 click 造成双动作 |
| 鼠标点击按钮 | 操作完成后 `blur()`，使键盘焦点回到游戏 |

---

## 6. 物理、碰撞与导航

### 6.1 瓦片碰撞

`collidesAt(x, y, r)` 以圆与轴对齐矩形（瓦片）检测：仅 `brick / steel / water` 为实体；`bush` 和地面不阻挡；世界边界视为实体。遍历圆包围盒覆盖的瓦片，取瓦片矩形上最近点求距离平方比较 `r² - 0.01`，对圆形车体更精确，也允许贴着墙角旋转。

| 对象 | 坦克 | 炮弹 | 视线 `lineOfSight` | 导航 BFS |
| --- | --- | --- | --- | --- |
| 地面 | 通过 | 通过 | 通过 | 通过 |
| 砖墙 | 阻挡 | 命中并扣 1 耐久 | 阻挡 | 阻挡（不规划破墙） |
| 钢板 | 阻挡 | 命中并消失 | 阻挡 | 阻挡 |
| 水面 | 阻挡 | 飞越 | 通过 | 阻挡 |
| 灌木 | 通过（0.62× / 敌军 0.72× 减速） | 飞越 | 阻挡 | 通过 |

### 6.2 坦克实体碰撞

目标：任意两辆存活坦克的圆心距必须 `≥ r₁ + r₂ + 0.5px`，做到“撞在一起而不是叠在一起”。

1. **移动前三重检查**（`moveTankFree(tank, dx, dy)`）
   - 先查墙体 `collidesAt`。
   - 再查其它存活坦克 `tankOverlapAt(tank, nx, ny, 0.5)`（玩家 + 全部敌军，含正在出生的敌军）。
   - 按 X、Y 轴分别尝试，任一轴被坦克挡住时记录 `blockedByTank`；这样斜向移动时可以沿另一辆坦克或墙面滑动，而不会穿透。
2. **玩家推挤**：玩家主动驶向后退中的敌军时，敌军每帧后撤会让出间隙，玩家仅在前方距离足够时才前进，形成“顶着走”的推挤效果，既不会重叠也不会卡死。
3. **出生 / 复活兜底**（`separateTanks()`）：对 `spawnT <= 0` 的存活敌军与存活玩家做两轮遍历，若圆心距小于 `r₁ + r₂ + 0.5` 则按质量权重（重型 1.7、中型/玩家 1、轻型 0.8）沿连线推开；推开用仅撞墙的 `moveTank`，避免在分离阶段被其它坦克互相拒绝。该函数主要处理调试传送、同一出生点重叠、玩家在敌军旁复活等极端情况。

### 6.3 半格净空导航（20px 网格 BFS）

**为什么不用 40px 瓦片网格？** 40px 网格的中心点在 80px 宽（两格）走廊中距离墙面固定只有 20px。重坦碰撞半径 28px、中坦/玩家 25.5px，若让它们朝瓦片中心行驶，会在两格走廊口因撞墙而卡住；而 40px 窄缝（一格）直径又放不下任何坦克。把导航细化到 20px 半格后：

- 80px 走廊内有 4 列半格中心，距两侧墙分别为 10 / 30 / 50 / 70px，其中 30px 与 50px 两个中心对重坦（净空需求 29.8px）可用，重坦可以沿走廊中线通过。
- 40px 窄缝内半格中心距墙最多 20px（实际采样中心为 10/30px 偏移），对三种净空半径均不可用——与车体物理碰撞（直径最小 43px）保持一致，不会规划出坦克过不去的路线。

**实现步骤（`computeFlow()`）**：

1. 以玩家坐标（阵亡时为出生点）为中心，在 7 圈半格内找到最近的可通行格作为 BFS 起点。
2. 对三种净空半径分别执行 4 邻域均匀 BFS，得到 `navDist[cls][node]`（`Int16Array`，-1 表示不可达）：
   - `scout`: 23px；`medium`: 27.5px；`heavy`: 29.8px（均比物理半径留出 1–1.8px 余量）。
   - 可通行判定：`!collidesAt(cx, cy, R)`，即同时考虑砖墙、钢板、水面与边界。
   - 使用预分配队列 `navQueue` 与 `navDist` 数组，不在热路径分配对象。
3. 触发时机：每 0.22s 定时重算；`flowTimer = 0` 可在关卡加载、玩家复活/阵亡、砖墙被毁、调试传送、无战斗受阻时立即失效重算。

**取步（`navDirectionFor(e)`）**：

1. 在 4 圈内找离敌车最近且 `navDist >= 0` 的连通节点；找不到返回 `null`（原地等待）。
2. 在 `dist - 1` 的 4 邻域候选中：
   - 用 `tankBlockingPoint(e, cx, cy)`（其它坦克距离目标中心 `< r_e + r_t + 4` 视为占用）预判占位；
   - 优先选未被占用且朝向玩家投影最大的候选，实现提前换道绕开前车；全被占用时退回投影最大的候选，物理上排队等待；
   - 目标节点为 `curD - 1` 层，保证沿距离场单调靠近；若位于目标格附近则直接朝目标格中心移动，进入 12px 内停止。
3. 返回单位方向与目标格是否为灌木（灌木内降速）。

### 6.4 敌军 AI 决策

每辆敌军的 `updateEnemy(e, dt)` 状态化简图：

```
if spawnT > 0: 播放出生烟雾 / 护盾，倒计时，不行动
d = 到玩家距离；los = 玩家存活 && lineOfSight(...)
if los:
    inCombat = true
    预判瞄准：目标点 = 玩家位置 + 玩家速度 × 弹道飞行时间 × lead
    aim = atan2(...) + 周期摆动(wobble, seed) + 固定散布(jitter 在开火时加)
    if d > prefMax:      followFlow()   // 远距离沿净空路径接近，不直线硬撞
    else if d < prefMin: 后退（0.58× 速度），被挡则 followTimer 期间改用路径
    else if strafe:      垂直环绕（0.46× 速度，周期换向），被挡则短暂改用路径
else:
    followFlow()；无视线时炮塔朝移动方向
```

- 开火条件：`reload <= 0`、`los`、实际炮塔角与目标角偏差 `< 0.075 rad`；开火后装填乘以 `rand(0.92, 1.14)`，并叠加 `jitter` 随机散布。
- `blockedTimer > 0.16s`：战斗中切换为沿路径机动 0.85s 并反向环绕；非战斗只强制刷新导航。
- **防顶死避让**：被其它坦克阻挡累积 `tankBlockTimer > 0.3s` 时，按顺序探测“侧向 ±90° → 后退 180° → 前方 ±45°”五个方向在 `max(34, radius×1.6)` 距离（半程与全程）是否同时满足不撞墙、不与坦克重叠（额外 2px 余量）；找到则沿该方向避让 0.5s，并翻转下次优先侧向，随后回到导航。典型场景是两辆车在拐角互相挡住对方唯一前进方向，此时其中一辆会短暂后退让出通道。
- 出生逻辑（`updateSpawner`）：初始计时 `0.85 × spawnInterval倍率`；间隔 `关卡基数 × 难度倍率 × rand(0.86, 1.14)`；同屏上限 `max(2, maxActive + maxActiveDelta)`；`pickSpawnPoint()` 轮询出生点，要求 66px 内无敌军、104px 内无玩家，不满足则 0.3s 后重试。新敌车 `spawnT = 0.85s`，出生动画期间无敌（炮弹命中只溅火花并播放钢板声）。
- 重伤阈值：生命低于 50% 时周期冒出深色烟雾。

### 6.5 炮弹与伤害

- **子步进**：`updateBullets` 按速度计算子步数 `ceil(speed * dt / 6)`，每子步最多移动 6px，避免高速炮弹穿过 40px 墙或小坦克。
- **碰撞顺序**：世界边界 → 瓦片（砖 / 钢）→ 坦克。玩家炮弹只检敌军，敌方炮弹只检玩家。
- **砖墙**：每次命中 `hp - 1`，记录瓦片闪光与碎屑；`hp <= 0` 时置 `null`、生成 14 块碎砖、触发崩塌音与轻微震屏，并使导航场立即失效。第一击后使用受损贴图。
- **钢板**：不扣耐久，产生火花、辉光与高音回响。
- **坦克受击**：敌军命中先播放 `Sfx.hit(false)`（致命一击也先触发金属撞击，再叠加爆炸声）；玩家无敌时转为跳弹火花 + 钢板声 + “跳弹”浮字；否则扣血、闪白、红晕、震屏、飘字，生命归零进入击毁流程。
- **玩家炮弹 vs 敌方炮弹**：两两检测圆心距 `< √90 ≈ 9.5px` 即同时湮灭并溅火花、播放轻回响。
- **生命周期**：玩家炮弹 2.4s、敌方 2.8s；出界或超时消失（出界时少量火花）。
- **伤害数值**：玩家 40；轻型 16 / 中型 22 / 重型 30 再乘难度 `enemyDamage`。
- **得分**：击毁基础分 100 / 150 / 250 × `scoreMult`；通关奖励 `(200 + 关卡序号×150 + 剩余车组×60) × scoreMult`（四舍五入）。
- 玩家受击的无敌保护：开局 1.6s、复活后 2.8s；无敌期间显示旋转虚线护盾环。

---

## 7. 渲染管线

### 7.1 画布与缩放

- HTML 中 `<canvas id="game" width="960" height="600">`，CSS `width:100%; aspect-ratio:960/600`。
- `resizeCanvas()` 读取 CSS 尺寸与 `devicePixelRatio`（上限 2.5），按实际像素重设后备缓冲；`ResizeObserver` 与 `resize` 事件共同监听。
- `render()` 每帧把变换设为 `(backingW / 960, 0, 0, backingH / 600, shakeX, shakeY)`：所有绘制代码始终使用 960×600 的逻辑坐标，天然适配任意 DPR 与容器宽度；震屏只需平移少量像素。

### 7.2 预渲染：贴图与地面

**贴图（2× 离屏 Canvas，启动时 `initSprites()` 生成一次）**

| 贴图 | 变体 | 细节 |
| --- | --- | --- |
| 砖墙 | 3 款 × 完好/受损 | 4 层错缝砖块、砂浆颗粒、每块砖顶部/左侧高光与底部阴影；受损版叠加裂纹、缺口与压暗尘土 |
| 钢板 | 3 款 | 斜向渐变、圆角倒角、内嵌板、X 形加强筋与中心铆钉、8 颗径向高光铆钉、刮痕与锈斑 |
| 灌木 | 3 款（48×48，绘制时外扩 4px 覆盖邻格） | 固定种子随机分布的四层叶簇（暗底 → 中间 → 亮叶 → 叶尖高光）、叶脉与投影；用 `destination-out` 挖出半透明叶隙，使下方坦克若隐若现 |

**地面（`buildGround(seed)` → 1920×1200 持久离屏 Canvas）**

按 `mulberry32(seed)` 程序化生成：底色渐变 → 约 95 个大型色斑 → 两条 S 形车辙土路（宽笔触 + 内芯 + 双轮辙）与两条纵向浅路 → 干裂纹 → 7 个弹坑（径向渐变 + 高光弧 + 放射碎屑）→ 9000 个细颗粒 → 170 颗带高光与投影的碎石 → 520 簇三叶草 → 干草秆 → 四边压暗 → 大暗角。不同难度使用不同种子偏移（简单 +0、中等 +43、困难 +97），因此同一关在不同难度下地面细节也不同。

### 7.3 每帧绘制顺序

```
清除画布，设置世界变换与屏幕震动偏移
1. 绘制地面 groundCanvas（含此前累积的车辙、焦痕）
2. 水面（动态波纹与岸线，见 7.4）
3. 砖墙 / 钢板的地面投影（右下偏移 3.2 / 4.2px）
4. 砖墙与钢板贴图
5. 瓦片受击白光
6. 敌军坦克（先）→ 玩家坦克（后）
7. 灌木（覆盖坦克，形成隐蔽）
8. 玩家瞄准辅助线（仅在 playing / paused）
9. 炮弹
10. 粒子（烟雾、辉光、冲击环、火花、碎屑、落叶、飘字）
11. 玩家头顶倒三角指示与上下浮动
12. 屏幕暗角
```

**层序设计意图**：水面在坦克下方；砖/钢在坦克下方但炮弹在其上方；灌木在坦克上方形成“藏身”效果；瞄准辅助线覆盖灌木与坦克；炮弹与粒子永远最清晰。

### 7.4 水面

水面不使用贴图，而按邻接掩码动态绘制：

- 每个水格检查上下左右是否为水，在“两侧都不是水”的角使用 13px 圆角，相邻水格互相外扩 0.6px 消除接缝，形成连通的池塘 / 河道。
- 先以 6px 半透明深色描边做泥岸，再填充水深渐变，裁剪后画 5 条正弦漂移的高光弧与 1 个弱闪烁反光点，最后描 1.2px 浅色岸线。
- 水格碰撞为实体但绘制顺序不参与实体队列。

### 7.5 坦克绘制 `drawTank(c, t)`

全部为 Canvas 2D 矢量实时绘制，按“投影 → 车体 → 炮塔 → 受击/护盾”分层：

1. **地面投影**：右下偏移 4.5 / 5.5px 的深色圆角轮廓（车体 + 炮管 + 炮塔）。
2. **玩家识别环**：履带外 5.5px 的旋转虚线圆（`animTime` 驱动）。
3. **车体（旋转到 `hullAngle`）**：
   - 两条履带：圆角底槽 + 裁剪的 6.2px 节距履带板（高光条 + 深色缝隙，偏移量来自 `treadPhase` 实现滚动）+ 内外侧渐变明暗 + 描边。
   - 车体圆角矩形：纵向高光渐变 + 裁剪在车体内的三块迷彩斑（`patchA / patchB / dark`）+ 外描边 + 内高光。
   - 挡泥板与工具箱（左右）、首上装甲接缝、驾驶舱盖、前灯（宽车体）、拖钩、后部发动机舱格栅、排气管、4 颗铆钉。
   - 战损熏痕：随 `1 - hp/maxHp` 增大的深色椭圆。
4. **炮塔（旋转到 `turretAngle`，沿 `recoil` 后移 3.4px）**：
   - 摆动天线 + 识别色尖端；渐变炮管、加固环、炮口制退器与开槽；防盾；椭圆（玩家/中/轻）或梯形重装甲（重型）炮塔本体 + 裁剪迷彩 + 高光弧。
   - 车长舱盖与高光、识别标记（玩家米白五角星 / 敌方红色菱形）、炮塔铆钉。
   - 炮口焰：`muzzleFlash > 0` 时叠加径向辉光 + 三片加色绘制的焰舌。
5. **受击闪光**：`flash > 0` 时在坦克中心叠加加色径向光斑。
6. **护盾**：敌军 `spawnT > 0` 显示旋转虚线出生环；玩家 `invuln > 0` 显示反方向旋转的无敌环。

出生淡入：`spawnT > 0` 时按时间从约 0.08 透明度升至 1；`hit flash`、`muzzleFlash`、`recoil` 均在 `updateEnemy / updatePlayer` 中按 `dt` 衰减。

### 7.6 瞄准辅助线 `drawAimGuide`

- 仅 `playing / paused` 且玩家存活时绘制。
- 从炮口前方 4px 起沿 `turretAngle` 每 4px 步进射线，最多 270px；遇到砖 / 钢 / 边界或未出生以外的敌军即停，并记录命中类型。
- 绘制流动虚线（`lineDashOffset = -animTime * 28`）与终点准星（圆环 + 四刻度 + 脉冲缩放）；命中敌军时变为橙色并加实心点，命中墙体为浅色，空中为米白。
- 准星只做视觉提示，不改变任何伤害或命中判定；真正命中仍由炮弹物理决定。

### 7.7 粒子、飘字与地面刻痕

- **粒子类型（7 种）**：`smoke`（径向不透明圆，逐帧变大变淡）、`glow` / `spark`（`lighter` 加色混合）、`ring`（扩展开裂的冲击环）、`debris`（旋转碎片，带高光边）、`leaf`（飘落椭圆叶片）、`text`（描边 + 填充的飘字）。
- **粒子上限与回收**：`addParticle` 遇到超过 620 个时从头部裁剪；`updateParticles` 逆序遍历移除过期粒子。
- **预设效果函数**：`spawnSparks`、`burstHit`（坦克命中）、`spawnMuzzleFx`、`emitMuzzleSmoke`、`emitDust / emitEnemyDust`（行驶扬尘）、`emitLeaf`、`emitDamageSmoke`、`spawnBrickDebris`、`explosion`（按 `scale` 缩放辉光、冲击环、火花、烟雾、残骸数量）。
- **持久化刻痕**：车辙 `stampTracks(t)` 与残骸焦痕 `stampWreck(x, y, r)` 直接画到 `groundCtx`（地面离屏画布，2× 变换）上，因此不会每帧累积对象、也不会随镜头或爆炸清除；新关卡时随地面重建自然消失。
- **震屏**：全局 `shake`，加/减震源取最大值，`decayShake` 每帧减 `22 * dt`；`render` 中用随机位移应用到世界变换。
- **受伤红晕**：DOM 层 `.hit-vignette.flash` 通过移除/强制重排/重新添加类触发 0.46s CSS 动画，不阻塞 Canvas 渲染。

---

## 8. 音效系统（Web Audio 实时合成）

### 8.1 引擎结构

`Sfx` 是独立 IIFE 闭包，首次用户手势（点击 / 按键 / 清空记录）调用 `Sfx.unlock()` → `init()` 时延迟创建：

```
引擎：Osc(saw 34→52Hz) + Osc(tri 17→26Hz) + Osc(sq 51→78Hz) + 带通噪声(140Hz)
      → engineMix → WaveShaper(tanh) → lowpass(240→520Hz) → LFO 颤音(17→26Hz) → engineGain ──┐
履带：噪声 → highpass(320Hz) → bandpass(1150Hz) → LFO 颤音(14→15Hz) → trackGain ─────────────┤
一次性音效源（fire / hit / steel / explosion / ...）──────────────────────────────────────────┤
音乐：mTone() / mNoise() 音符 → musicBus(Gain 0.34 × duck) → 音乐专用 DynamicsCompressor ────┤
                                                                                              ▼
                                                                                     master Gain(0.9 或 0)
                                                                                              │
                                                                                     DynamicsCompressor
                                                                                     threshold -15dB / knee 18
                                                                                     ratio 6 / attack 2ms / release 0.2s
                                                                                              ▼
                                                                                         destination
```

- **懒加载原因**：浏览器自动播放策略要求用户手势后才能启动 `AudioContext`；未初始化前所有 `Sfx.*` 调用安全空转。
- **噪声缓冲**：启动时生成 1.5s 白噪声 `AudioBuffer`，`noise()` 每次随机起点循环播放并按需滤波，避免反复生成缓冲。
- **包络**：`env(g, t, peak, attack, dur)` 使用指数上升 / 指数衰减到 0.0001，防止爆音；`tone()` 支持频率指数扫频 `freqEnd`、延迟、波形类型。所有新建包络 GainNode 的初值均为 `gain.value = 0`，避免首个自动化事件之前漏出原始采样（消除音符起始爆音）。
- **分层瞬态工具**：`burst(o)`（支持亚毫秒起音、短暂保持、扫频与可选 WaveShaper 软削波 `drive` 的噪声层，`shaperCurve()` 缓存归一化 `tanh` 曲线）与 `ring(o)`（支持亚毫秒起音与滑音的振荡器层）用于合成炮口爆轰与装甲命中音效：爆裂瞬态、饱和冲击波、次低频轰鸣、延迟回响与不和谐金属模态。
- **引擎与履带**：柴油机多谐波核心（锯齿波基频、三角波次低频、方波谐波与燃烧噪声）经软削波（`shaperCurve(0.7)`）、低通滤波与锯齿波 LFO 幅度调制形成“突突”脉动；履带层为高通 / 带通噪声并叠加履带节距频率的锯齿波颤音，仅在行驶时出声。`setEngine(level, moving)` 每帧仅通过 `setTargetAtTime` 设置平滑目标值（怠速 35Hz → 行驶 52Hz，滤波 300→520Hz，履带增益 0→0.054），因此怠速低鸣、起步与停车过渡平滑。
- **背景音乐总线**：音乐音符经过 `musicBus`（淡入淡出与闪避控制）及专用 DynamicsCompressor 后汇入主压缩器，使音乐铺底持续存在而又不影响炮火峰值。
- **动态压缩**：多路爆炸、命中、引擎与音乐同时发声时由压缩器链路收拢峰值。

### 8.2 音效配方

| API | 构成 | 触发时机 |
| --- | --- | --- |
| `fire(isPlayer, kind)` | 五层爆轰结构：出膛激波瞬态（高通 / 带通噪声，0.5ms 起音）+ 软削波扫频噪声爆轰主体（drive 0.55）+ 下滑音次低频冲击波（正弦 148→38、三角波 82→28、正弦 46→21Hz）+ 延迟远场回响（0.15s / 0.38s）+ 炮闩复进机械声；玩家最响，重坦更低沉更悠长（音高 ×0.8、长度 ×1.28），轻坦更高更短促（音高 ×1.26、长度 ×0.78） | 玩家 / 敌军开火 |
| `hit(isPlayerHit)` | 撞击瞬态（高通 + 带通噪声爆裂）+ 9 个非谐波衰减金属模态（基频 352Hz × 1 / 1.58 / 2.31 / 3.17 / 4.05 / 5.42 / 6.75 / 9.1 / 11.3，音高带随机微扰）+ 车体闷响（正弦 124→42Hz、三角波 66→29Hz、软削波低通噪声）+ 延迟碎屑颤动；玩家受击时模态衰减 ×1.4、音高更低并叠加刮擦失真层 | 每次炮弹命中坦克装甲（含致命一击） |
| `steel()` | 跳弹金属声：高通撞击瞬态 + 6 个钢板非谐波模态（基频 1180Hz × 1 / 1.47 / 2.09 / 2.93 / 3.88 / 5.13）+ 下滑音跳弹尖啸（正弦 3100→1250Hz、三角波 4650→2400Hz）+ 轻微钢板闷响 | 命中钢板、无敌跳弹、炮弹对撞、出生护盾 |
| `brick(shatter)` | 带通噪声 560→240Hz + 正弦 96→45Hz；`shatter=true` 追加 3 段延迟低通/带通碎裂声 | 砖墙受击 / 崩塌 |
| `explosion(big)` | 低通噪声 1700→65Hz + 高通噪声 + 正弦 112→27Hz + 三角波 62→24Hz + 3 段延迟爆炸回响 | 坦克被击毁（中型/重型与大爆炸 `big=true`） |
| `reload()` | 720→940Hz 三角波短音 + 高通小噪声 | 玩家装填完成瞬间 |
| `empty()` | 190→140Hz 短音 + 高频小噪声 | 装填未完成时按 Enter |
| `spawn()` | 170→420Hz 三角波 + 上行带通噪声 | 敌军 / 玩家出生或复活 |
| `ui()` | 520→640Hz 短音 | 菜单选择、暂停、清空等交互确认 |
| `stageClear()` | 三角波旋律 G4-C5-E5-G5 + 低音 | 非最终关通关 |
| `victory()` | G4-C5-E5-G5-C6 旋律 + 低音叠层 | 战役胜利 |
| `defeat()` | 锯齿波下行 + 正弦低音下行 | 作战失败 |
| `setEngine(level, moving)` | 驱动柴油机与履带两层（见 8.1）：行驶时增益 0.072 / 音高 52Hz / 滤波 520Hz / 履带增益 0.054；怠速时增益 0.033 / 音高 35Hz / 滤波 300Hz；停车为 0；所有变化以 `setTargetAtTime`（0.09–0.16s）平滑过渡 | 每帧由 `update` 调用：行驶 1.0、怠速 0.42、暂停/阵亡/结算 0 |

- 静音：`muted` 保存在 `localStorage('tk-muted')`，`master.gain` 平滑归零（音乐同样受控）；`stats` 记录各音效调用次数（含 `engineUpdates`、`musicStarts`、`musicStops`、`musicSteps`）供调试快照读取。
- 所有音效与音乐均为参数化合成，无任何 `.mp3 / .wav / .ogg` 文件。

### 8.3 背景音乐

- **编曲**：完全由 Web Audio 实时合成的 104 BPM、d 小调 16 小节循环（单小节约 2.31s，整段循环约 36.92s），分为 A / B 两个 8 小节乐段，均以属和弦 A 收束，循环首尾无缝衔接。配器包括：每小节四音持续和弦铺底（三角波 + 失谐锯齿波，带保持-释放 `sustain` 包络）、八分音符行进锯齿贝斯（第 6 / 14 步跳高八度）、第 1 / 3 拍底鼓、第 2 / 4 拍军鼓加弱拍鬼音、八分音符踩镲（B 段加入十六分）、第 8 / 16 小节末尾的落地通鼓过门，以及带低八度垫音的铜管质感锯齿波主旋律（A / B 段旋律不同）。所有音符由 `mTone()` / `mNoise()` 生成并汇入 `musicBus`。
- **调度**：`musicScheduler()` 每 45ms 运行一次，在 AudioContext 时钟上提前 0.3s 排入音符（`MUSIC_STEP_DUR = 60 / 104 / 4`）；若定时器被后台节流，则跳过积压音符并把 `musicNext` 重置到 `currentTime + 0.04`；步进计数到 256 步（16 小节）回绕，因此音乐持续无缝播放。
- **生命周期与闪避**：

| 场景 | 调用 | 音乐行为 |
| --- | --- | --- |
| 开始游戏 / 进入下一关 | `Sfx.startMusic()` | 未播放则从第 0 步开始；已在播放则把闪避恢复为 1.0；增益淡入 |
| 暂停 | `Sfx.setMusicDuck(0.55)` | 降低音量继续播放 |
| 继续 | `Sfx.setMusicDuck(1)` | 恢复满音量 |
| 通关（非最终关） | `Sfx.setMusicDuck(0.45)` | 在通关提示音下继续轻声播放，直到进入下一关 |
| 胜利 / 作战失败 | `Sfx.stopMusic()` | 约 0.3s 淡出后由胜利 / 失败乐句接管 |
| 返回首页 | `Sfx.stopMusic()` | 停止；首页本身不播放背景音乐 |

- **混音目标**（OfflineAudioContext 实测）：音乐 RMS ≈ −30 dBFS、峰值 ≈ −11 dBFS，整段循环响度平稳，峰值低于主炮（≈ −7 dBFS）；闪避只缩放 `musicBus.gain`，静音仍统一作用于 `master.gain`。

---

## 9. UI、HUD 与交互设计

### 9.1 页面结构与视觉语言

- **主题**：两套基于 CSS 变量的视觉主题，由 `<html data-theme="dark|light">` 切换，默认 `dark`；两套主题共用同一套语义变量（`--accent-text`、`--surface-sunken`、`--panel-bg-1/2`、`--frame-bg-*`、`--briefing-bg-*`、`--key-bg-*` 等），`html[data-theme="light"]` 只覆盖变量值；Canvas 战场画面与贴图不随主题改变。
  - **夜间模式（战时指挥台 / 野战简报）**：暗橄榄底色（`#10130d`–`#161a12`）叠加径向暖光、等高线重复渐变与 SVG 噪点做旧；面板为带左上角信号赭黄角标的钢制仪表板；正文使用做旧纸色（`#efe6d0`），信号色为赭黄（`#d99a3d / #f2b95c`）、危险橙红（`#dd5c34`）、成功橄榄绿（`#97ab61`）。
  - **白天模式（暖纸色野战简报）**：暖纸底色（`#f1ead9`–`#ddd3bb`）叠加柔和暖光与浅色等高线；面板为米白纸面（`#f9f4e8`–`#ebe3cf`），正文改为深橄榄墨色（`#29261a`），浅底上的强调文字与边框改用深赭黄（`#8a4f0d`）、深橄榄绿（`#4c6520`）与深砖红（`#a83615`）；填充型控件仍使用亮赭黄（`#cf8c2b / #e6a848`）配深色墨字；画框、键帽、浮层与 Toast 通过对应变量切换为浅色做旧钢框 / 象牙键帽 / 纸面卡片。
- **字体**：`Bahnschrift / DIN Alternate / Microsoft YaHei` 作为 UI 与数字字体（数字使用 SemiCondensed 与等宽数字特性）；关卡名使用 `STZhongsong / Songti SC / SimSun` 衬线体，形成“军用地图标题”的对比。
- **顶栏**：品牌徽标 + 标题；右侧依次为状态胶囊（等待出击 / 战斗中 / 已暂停 / 防线突破 / 战役胜利 / 作战失败，带呼吸点）、`白天模式 / 夜间模式` 切换按钮（太阳 / 月亮图标由 CSS 按主题显隐，`title` 为「切换白天 / 夜间模式」，`aria-label` 随当前模式更新）、`清空记录`、`音效 开/关`、`暂停/继续`、仅图标的 GitHub 图标链接（`target="_blank" rel="noopener noreferrer"`，无障碍名称与 `title` 为完整地址）。
- **主区**：左为标题条（关卡编号、衬线关卡名、目标、难度徽章、敌军剩余数）+ 带 4 颗螺栓的钢制画框、Canvas、受伤红晕、`#overlay` 浮层；右为三块面板（车组状态、战况、操作）。
- **战场区标题条**的难度徽章颜色随难度变化（简单橄榄绿、中等赭黄、困难橙红）。

### 9.2 HUD 同步机制

`updateHUD()` 在 `update()` 每帧末尾、状态切换与菜单设置变化时调用；通过 `setText / setWidth` 与节点上的 `_txt / _w` 缓存比较，只有变化才写 DOM；进度条宽度以字符串比较避免无意义重排。

| 区域 | 内容 | 数据来源 |
| --- | --- | --- |
| 车组状态 | 装甲值（分段进度条，>60 绿 / 30–60 赭 / ≤30 红）、火炮（就绪/装填中/重编中/离线 + 装填进度条）、炮口方位（8 方位 + 精确度数）、剩余车组菱形（槽位数 = 难度车组数） | `player.hp`、`player.reload / reloadMax`、`player.turretAngle`、`lives`、`diffCfg().lives` |
| 战况 | 战功 6 位补零、击毁 `已击杀 / 本关总数`、三枚关卡进度斜切条、敌方兵力卡（轻/中/重剩余数量，归零变暗） | `score`、`levelKills`、`levelTotal`、`levelIndex`、`typeTotals - killByType` |
| 操作 | `WASD / 方向键 / Enter` 键帽、当前步进角度、`Q / E` 与 `P / M` 提示、`炮口步进` 下拉框 | `keyVisuals[code]` 高亮、`turnStepDeg` |
| 顶栏 | 状态文案与颜色、主题文案与 `aria-label`、音效文案与 `aria-pressed`、暂停按钮可用性 | `state`、`currentTheme`、`Sfx.isMuted()` |

### 9.3 浮层（Overlay）系统

- 所有浮层共用容器 `#overlay[role=dialog][aria-modal=true]`，`showOverlay(html, primaryAction)` 写入简报卡片 `.briefing`、取消隐藏、记录 `overlayAction` 并聚焦主按钮；`hideOverlay()` 清空内容并隐藏。
- 浮层种类：首页简报（`start`）、暂停（`resume`）、关卡突破（`next`）、战役胜利（`start`）、作战失败（`start`）。按钮统一带 `data-action`，由 `#overlay` 上的事件委托调用 `doAction()`。
- **首页简报**内容：文档号 + 倾斜印章、标题、两行导语、难度单选卡（`role=radiogroup`）、敌军数量设置行（`−` / 数字输入 / `+` / `自动`）、三行操作速查、主按钮 `开始战斗` 与 Enter 提示。
- **首页设置联动**：难度、敌军数量、炮口步进改变时同步调用 `applyDifficultyUI()`、`updateEnemyCountUI()`、`refreshMenuPreviewCounts()`、`updateHUD()`，使菜单背后的“敌军剩余 / 击毁 x/y / 兵力构成”预览立即反映当前选择（例如手动设 15 辆时 HUD 显示 `15` 与按兵种配比循环后的构成）。
- **窄屏策略**：`≤ 880px` 时 `#overlay` 改为 `position: fixed; inset: 0; z-index: 60` 的全屏模态并带主题适配的模糊背景（`--overlay-bg-solid`），避免宽 352px 的小画布裁切 500px 高的简报卡片；卡片 `margin: auto` 兼顾居中与滚动。

### 9.4 敌军数量设置的手工模式

- 状态变量 `enemyCountOverride: number | null`：`null` 表示自动，整数表示手动每关数量（1–30）。
- **数据生成（`currentCompFor(levelObj)`）**：自动时取该关当前难度变体的 `comp`；手动时 `buildEnemyComp(baseComp, n)` 以 `baseComp[i % len]` 循环取前 n 辆——N 大于基准编成时按原兵种比例补齐，N 小于时截取前 N 辆。难度仍决定敌军属性、地图、车组与得分倍率。
- **UI 同步（`updateEnemyCountUI`）**：自动时输入框显示当前难度第 1 关预设数、加 `.is-auto`（灰白底）、`自动` 按钮 `aria-pressed=true`、提示 `自动 · 中等 6 / 8 / 10 辆`；手动时输入框变为赭黄高亮、提示 `手动 · 每关 N 辆`；按当前值禁用边界处的 `−`（1）或 `+`（30）。
- **输入校验**：
  - `input` 事件：仅当解析为 `1–30` 的整数时实时应用，不打断正在键入的字符（如输入 `12` 不会先被改写）。
  - `change` / 失焦 / Enter：`commitEnemyInput()` 统一收口：空串或非数字回到自动；小于 1 钳到 1；大于 30 钳到 30 并回写控件。
  - 步进按钮：`stepEnemyCount(±1)` 以“自动模式的当前默认值”为起点首次进入手动，之后按手动值增减。
  - 自动按钮：`setEnemyCountOverride(null)` 移除 `tk-enemy-count` 并恢复自动显示。
- **持久化**：`setEnemyCountOverride` 写入/移除 `tk-enemy-count`；`boot` 校验范围后恢复；清空记录时移除并回到自动。

### 9.5 响应式与可访问性

| 断点 | 布局变化 |
| --- | --- |
| `≥ 1121px` 且高度 `> 820px` | 双栏：战场 + 306px 侧栏 |
| `≥ 1121px` 且高度 `≤ 820px`（如 1366×768） | 收紧页面最大宽度、侧栏间距、面板内边距、浮层内边距与简报行高，使整页在一屏内显示（实测 1366×768 `scrollHeight = 768`） |
| `≤ 1120px` | 侧栏移到战场下方，变成 3 列面板网格；`≤ 880px` 变 2 列（操作面板通栏）；`≤ 680px` 单列 |
| `≤ 880px` | 浮层改为全屏模态 |
| `≤ 680px` | 顶栏换行，操作按钮收紧，键位/设置控件适配窄屏 |

- 语义与无障碍：按钮均为真实 `<button>`；焦点在按钮或链接上时 `onKeyDown` 不拦截 Enter / Space，交给浏览器原生激活；主题切换按钮经键盘激活后保留焦点，仅鼠标 / 触摸点击后移除焦点；难度为 `role=radio` + `aria-checked`；装甲/装填条为 `role=progressbar` 并动态更新 `aria-valuenow`；toast `role=status aria-live=polite`；图标链接有 `aria-label`；所有关键控件有 `:focus-visible` 描边；`prefers-reduced-motion` 下动画与过渡缩至 0.001ms。
- 键盘可达性：首页全部设置可纯键盘操作（方向键切难度、数字键直选、Tab 到输入框/步进/自动按钮、Enter 开始）。

### 9.6 Toast 与清空记录

- `#toast` 固定底部居中，`showToast(msg)` 添加 `.is-show` 并在 2400ms 后移除；连续调用会重置计时器。
- `清空记录` 按钮调用 `clearAllHistory()`，详见第 10 节。

---

## 10. 持久化与一键清空历史数据

### 10.1 存储模型

| 键 | 值 | 写入位置 | 清空后默认 |
| --- | --- | --- | --- |
| `tk-diff` | `easy` / `normal` / `hard` | `setDifficulty()` | 不存在 → `normal`（中等） |
| `tk-enemy-count` | 整数字符串 `1–30`；自动模式不存 | `setEnemyCountOverride()` | 不存在 → 自动模式 |
| `tk-turn-step` | `10` / `15` / `20` / `30` / `45` | `setTurnStep()`（仅 `persist !== false`） | 不存在 → 30° |
| `tk-muted` | `1` / `0` | `Sfx.setMuted()` | 不存在 → 未静音 |
| `tk-theme` | `dark` / `light` | `applyTheme()`（仅 `persist !== false`，由 `toggleTheme()` 调用） | 不存在或非法 → `dark`（夜间） |

所有 `localStorage` 读写均包裹 `try/catch`（兼容隐私模式或 `file://` 存储受限场景），读取时做类型与范围校验。

`<head>` 中有一段内联脚本在样式表之前执行：仅当 `tk-theme === 'light'` 时立即给 `<html>` 设置 `data-theme="light"`，避免保存了白天偏好的用户首屏先闪一下深色；`game.js` 启动后再统一校验并同步控件。

### 10.2 启动恢复顺序（`boot()`）

1. 收集 `kbd[data-code]` 到 `keyVisuals` 映射（键帽高亮）。
2. `initSprites()` 生成全部贴图；`syncMuteUI()` 同步音效按钮。
3. 读取并校验 `tk-diff`、`tk-enemy-count`、`tk-turn-step`、`tk-theme`；`applyTheme(storedTheme, false)` 同步 `data-theme` 与切换按钮文案 / `aria-label`（不写回存储）；`setTurnStep(..., false)` 同样不写回存储。
4. `lives = diffCfg().lives`；`applyDifficultyUI()`；`loadLevel(0)` 构建地面、网格与预览 HUD。
5. `state = 'menu'`；`renderMenuOverlay()`；`updateHUD()`。
6. `resizeCanvas()` 并注册 `ResizeObserver`、`resize`、`keydown`、`keyup`、`blur`、`visibilitychange`、`#overlay` 的 click / input / change、顶栏按钮（含 `#themeBtn` 点击切换主题）、`turnStepSelect` 的 change。
7. `requestAnimationFrame(frame)` 启动主循环。

### 10.3 清空历史 `clearAllHistory()`

```
Sfx.unlock()
Sfx.setMuted(false)        // 取消静音；内部会写入 tk-muted，随后被清除
clearStoredKeys()          // 收集并删除 localStorage 中所有以 "tk-" 开头的键
applyTheme('dark', false)  // 恢复夜间模式并同步按钮，不写回存储
syncMuteUI()
setTurnStep(30, false)     // 恢复 30°，不写回存储
按当前状态处理：
  menu      → difficulty='normal'; enemyCountOverride=null; lives=cfgs.lives;
              applyDifficultyUI(); refreshMenuPreviewCounts(); updateHUD(); toast 恢复默认
  gameover  → difficulty='normal'; enemyCountOverride=null; applyDifficultyUI(); 重渲染失败浮层；updateHUD(); toast
  victory   → difficulty='normal'; enemyCountOverride=null; applyDifficultyUI(); 重渲染胜利浮层；updateHUD(); toast
  playing / paused / stageclear
            → resetDiffOnMenu = true; toast「已清空历史数据，显示模式已恢复，当前战斗不受影响」
```

- **为什么战斗中延迟重置难度与敌军数量**：当前关卡已按旧变体加载（地图、敌军属性、关卡节奏），中途切换会破坏一致性。因此炮口步进、静音与显示模式立即生效，`resetDiffOnMenu` 标记在 `goMenu()` 时把难度与敌军数量恢复默认；刷新页面时因存储已清空，同样恢复默认。
- 清空记录后的默认提示文案为「已清空历史数据：难度、敌军数量、炮口步进、音效与显示模式已恢复默认」。
- 结算界面（`gameover / victory`）清空后 `Enter` 立即以默认难度重新开始；`menu` 下所有设置控件即时回显默认。
- 清空逻辑以 `tk-` 前缀为边界，未来新增的同前缀持久化键会自动被纳入清理。

---

## 11. 可测试性与调试接口

### 11.1 `window.__tankDebug`

闭包内实现，挂在 `window` 上，仅用于自动化测试与开发排查，不参与正常游戏逻辑：

| 方法 | 作用 |
| --- | --- |
| `snapshot()` | 返回可序列化快照：`state`、`difficulty`、`turnStepDeg`、`enemyCountOverride`、`levelIndex/levelName`、`lives/livesMax`、`overlayAction/overlayHidden`、`levelKills/levelTotal`、`spawnQueue`、玩家位置/角度/装填/无敌、存活敌军（含缩放后属性）、子弹、各类瓦片计数、粒子数、按住的键、`audio` 上下文状态、静音、音乐状态（`musicOn / musicStep / musicDuck`）与各音效调用计数 |
| `setPlayer(x, y, turretAngle, hullAngle)` | 传送并设定朝向（会清除无敌） |
| `spawnEnemyAt(kind, x, y, angle)` | 直接生成敌车（`spawnT` 设为 0.001） |
| `spawnPoints()` | 返回当前关卡出生点与角度 |
| `populate(count)` / `arena()` / `releaseSpawns()` / `clearAll()` | 控制出兵队列：`arena()` 清场并暂停自动出兵；`clearAll()` 清空敌军与队列触发结算；`releaseSpawns()` 恢复出兵 |
| `invincible()` | 玩家无敌 9999s，用于长时间 AI / 碰撞压力测试 |
| `simulate(seconds)` | 以固定 1/60s 同步步进 `update()`，快速推进数十秒模拟而无需实时等待 |
| `auditTankOverlap(seconds)` | 模拟并逐帧审计：任意两辆敌军、敌军与玩家的最大重叠量 `r₁+r₂-d`、超过 1px 的违规次数与最差组合，返回最终存活敌军 |
| `hurtPlayer(amount)` / `hurtEnemy(index, amount)` | 直接扣血或击杀，验证扣血、复活、结算分支 |

### 11.2 验证策略与结果

开发期用无头 Edge + CDP（Chrome DevTools Protocol）驱动真实页面，测试覆盖 7 组、共 **157 项检查**，全部通过且无控制台错误：

| 套件 | 检查数 | 覆盖内容 |
| --- | --- | --- |
| 主流程与操作 | 28 | WASD 与墙体阻挡、10°/15°/20°/30°/45° 精确步进、12 步回环、长按/重复事件不连转、`Q/E` 任意角与弹道一致性、钢板/敌军/砖墙/敌方开火命中及音效计数 |
| 敌军数量 | 18 | 自动 / 手动切换、步进与边界（1/30）、键入实时生效、越界与空值提交规则、焦点输入不触发难度热键、Enter 确认并开战、三关生效、刷新持久化、编成循环配比 |
| 扩展能力 | 13 | `favicon.ico` 链接、GitHub 图标链接属性（`target=_blank`、`noopener noreferrer`、仅图标）、菜单与战斗内清空、toast、存储零残留、结算清空重渲染、默认值重启 |
| 难度体系 | 18 | 三档难度选择与持久化、车组/装填差异、敌车缩放属性（生命/伤害/装填/速度/弹速）、两击击杀、×0.8 / ×1.5 得分、困难同屏上限 +1 |
| 游戏流程 | 23 | 暂停冻结、Enter 恢复不误开火、继续/重开/顶栏暂停/blur 自动暂停、装甲状态样式、阵亡→复活无敌、三命耗尽→失败→重开/回首页、静音持久化、按住 Enter 连发、空仓声、胜利统计与更换难度 |
| 坦克碰撞 | 12 | 5 辆重坦汇聚、轻重混编近身缠斗、玩家顶推后退敌车、重叠出生分离、困难第 2 关 7 辆重坦过桥与两格窄门，全程最大重叠量 ≤ 0（始终保留 ≥ 0.5px 间隙） |
| 难度变体与寻路 | 45 | 9 张变体地图的敌军数 / 障碍物数 / HUD / 编成、清场→过关 / 胜利 / 重开，以及每个出生点重型坦克的 22s 寻路抵达与开火验证 |

此外验证了 `favicon.ico` 的 ICO 头（`00 00 01 00`，3 个 PNG 条目 16/32/48）与本地静态 HTTP 下全部资源返回 200 及正确 MIME 类型。

---

## 12. 扩展指南

### 12.1 新增关卡

1. 在 `LEVELS` 追加对象，为 `easy / normal / hard` 各写一份 15×24 的 `map`、`comp`、出生点与 `seed`。
2. 确认出生点、玩家出生点与半径 28 的圆不撞实体；用 20px 半格、净空 `29.8px` 做 BFS 确认每个出生点可达玩家出生点。
3. 难度徽章、关卡进度条、结算文案会自动适配 `LEVELS.length`。

### 12.2 新增敌军类型

1. 在 `ENEMY_SPECS` 添加数值规格，在 `ART` 添加绘制尺寸与配色；若半径超过 29.8px，需同步调整 `NAV_RADII` 并保证所有地图两格走廊可通行。
2. 在 `DIFFICULTIES` 各变体的 `comp` 中引用新 `kind`。
3. 检查 `drawTank` 中针对 `heavy` 的特殊轮廓分支，按需添加造型；`roster` 固定展示轻/中/重三行，新类型可复用其中一项或扩展 `buildRoster` 与网格列数。
4. 在 `navClassOf` 中把新类型映射到最接近的净空等级。

### 12.3 新增障碍物

需要同步修改：地图字符解析（`loadLevel`）、`isSolidTile`、`collidesAt`（若挡车）、`lineOfSight`（是否挡视线）、`hitTile`（若可被炮弹击中）、`drawTiles / drawWater / drawBushes` 的渲染分支、贴图生成（`initSprites`）与 `debug.snapshot()` 的 `tileCounts`。若新地形有通行逻辑，还需确认 `computeFlow` 的可通行判定。

### 12.4 调整难度或规则

- 数值统一放 `DIFFICULTIES` / `ENEMY_SPECS` / `PLAYER_*` 常量，避免散落魔法数。
- 新增持久化偏好时使用 `tk-` 前缀，即可自动被“清空记录”清除；同时在 `boot()` 中校验并恢复，在 `clearAllHistory()` 中重置默认值。
- 新增音效时在 `Sfx` 内用 `tone()/noise()`（或分层工具 `burst()/ring()`）组合，并在 `stats` 中计数，便于调试快照断言；音乐音符用 `mTone()/mNoise()` 写入 `musicBus`，并在 `scheduleMusicStep()` 中编排。

---

## 13. 已知约束与设计取舍

| 项 | 现状与原因 |
| --- | --- |
| 敌军不主动炸墙开路 | 导航把砖墙视为实体，只走可通行地面 / 灌木。这避免了“计划穿墙—卡在墙前反复开火”的复杂状态机；玩家仍可破坏砖墙，敌军流弹也会击碎砖墙并触发导航场重算 |
| 一格（40px）窄缝不可通行 | 所有坦克直径 ≥ 43px，半格导航与物理碰撞一致地将其判为不可通行；地图设计以此为前提，关键通道均为两格及以上 |
| 车体碰撞使用包围圆 | 用略大于视觉半宽、接近半长的圆近似矩形车体，兼顾转向顺滑与防重叠；极端端对端紧贴时外廓可能相切，但两车圆心距始终 ≥ 半径和 + 0.5px，不会互相穿插；炮管属于武器轮廓，未参与车体碰撞 |
| 难度与敌军数量在战斗中清空后延迟重置 | 保持当前关卡已加载的变体、属性与出兵队列一致，只在返回首页或下次启动时切换默认值 |
| 无固定时间步长累加器 | 物理用 `dt ≤ 50ms` 的变步长 + 炮弹 6px 子步进；正常 60/120Hz 下稳定，调试用固定 1/60s 模拟保证可重复 |
| 无触摸虚拟摇杆 | 游戏定位为键盘操作；窄屏下只保证布局、浮层与设置可用，不提供触屏驾驶 |
| 调试接口常驻 | 便于自动化验证与排障，不暴露网络或存储写入能力；发布时如需可移除第 18 节及 `boot()` 前的挂载 |
| 音频首帧依赖用户手势 | 浏览器策略要求；首次点击“开始战斗”或按键同时完成 `Sfx.unlock()` 与 `AudioContext` 创建 |
| `file://` 与 `localStorage` | 不同浏览器对 `file://` 源的隔离策略不同；所有读写均有 `try/catch` 降级为会话内状态，“清空记录”仍可即时重置内存状态 |

---

## 14. 关键文件与入口索引

| 关注点 | 代码位置（`game.js`） |
| --- | --- |
| 关卡与难度数据 | `LEVELS`、`ENEMY_SPECS`、`DIFFICULTIES`、`ART` |
| 主循环 | `frame()`、`update()`、`updateAmbient()` |
| 状态切换 | `startGame / nextLevel / goMenu / pauseGame / resumeGame / stageClear / triggerGameOver` |
| 输入 | `onKeyDown / onKeyUp / updatePlayer` |
| 坦克碰撞 | `tankOverlapAt / moveTankFree / separateTanks / tankBlockingPoint` |
| 导航与 AI | `computeFlow / navDirectionFor / updateEnemy / updateSpawner` |
| 炮弹与伤害 | `updateBullets / hitTile / damageEnemy / killEnemy / damagePlayer` |
| 渲染 | `render / drawTank / drawWater / drawAimGuide / drawBullets / drawParticles` |
| 预渲染 | `buildGround / buildBrick / buildSteel / buildBush / initSprites` |
| 音效与音乐 | `Sfx`（`fire / hit / steel / brick / explosion / setEngine / startMusic / stopMusic / setMusicDuck` 等） |
| 菜单与持久化 | `setDifficulty / setEnemyCountOverride / setTurnStep / clearAllHistory / updateHUD` |
| 启动与调试 | `boot / window.__tankDebug` |
