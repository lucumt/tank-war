/* ==========================================================================
   坦克大战 · 装甲突击
   纯原生 JavaScript + Canvas 2D + Web Audio，无任何外部依赖。
   操作：W A S D 移动车体 · 方向键调整炮口 · Enter 开火 · P 暂停 · M 静音
   ========================================================================== */
(function () {
  'use strict';

  /* ========================================================================
     1. 基础常量与工具函数
     ======================================================================== */

  const WORLD_W = 960;
  const WORLD_H = 600;
  const TILE = 40;
  const COLS = 24;
  const ROWS = 15;
  const TAU = Math.PI * 2;
  const GS = 2; // 地面 / 贴图预渲染倍率

  // 导航网格：20px 半格精度，按坦克尺寸做“净空”判定，避免重型坦克卡在窄道
  const NAV = 20;
  const NAV_COLS = 48;
  const NAV_ROWS = 30;
  const NAV_CLASS_ORDER = ['scout', 'medium', 'heavy'];
  const NAV_RADII = { scout: 23, medium: 27.5, heavy: 29.8 };

  const PLAYER_SPEED = 128;
  const FINE_TURN_SPEED = 2.0; // Q / E 连续微调炮口速度（弧度/秒）
  const PLAYER_DAMAGE = 40;
  const PLAYER_BULLET_SPEED = 560;
  const PLAYER_RADIUS = 25.5;
  const MAX_PLAYER_SHELLS = 3;
  const MAX_PARTICLES = 620;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const mod = (n, m) => ((n % m) + m) % m;
  const pad = (n, len) => String(n).padStart(len, '0');
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  function angleDiff(from, to) {
    let d = (to - from) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }

  function normAngle(a) {
    a = a % TAU;
    if (a > Math.PI) a -= TAU;
    if (a <= -Math.PI) a += TAU;
    return a;
  }

  function approachAngle(cur, target, maxStep) {
    const d = angleDiff(cur, target);
    if (Math.abs(d) <= maxStep) return target;
    return cur + Math.sign(d) * maxStep;
  }

  function mulberry32(seed) {
    let a = seed | 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function roundRect(g, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr);
    g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rr);
    g.lineTo(x, y + rr);
    g.quadraticCurveTo(x, y, x + rr, y);
    g.closePath();
  }

  function drawStar(c, cx, cy, outerR, innerR, points, rot, stroke, fill, lineWidth) {
    c.save();
    c.translate(cx, cy);
    c.rotate(rot);
    c.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / points;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    if (stroke) {
      c.lineJoin = 'round';
      c.lineWidth = lineWidth || 1.5;
      c.strokeStyle = stroke;
      c.stroke();
    }
    c.fillStyle = fill;
    c.fill();
    c.restore();
  }

  /* ========================================================================
     2. 关卡、坦克参数与美术配置
     ======================================================================== */

  const LEVELS = [
    {
      name: '前哨防线',
      start: { x: 480, y: 562 },
      spawns: [
        { x: 64, y: 54, angle: Math.PI / 2 },
        { x: 896, y: 54, angle: Math.PI / 2 },
        { x: 480, y: 54, angle: Math.PI / 2 }
      ],
      maxActive: 3,
      spawnInterval: 2.25,
      seed: 4101,
      variants: {
        easy: {
          map: [
            '........................',
            '........................',
            '..##....BB....BB....##..',
            '..##....BB....BB....##..',
            '........................',
            '.....##..........##.....',
            '.....##..........##.....',
            '........................',
            '..BB................BB..',
            '..BB................BB..',
            '........................',
            '....####...BB...####....',
            '........................',
            '........................',
            '........................'
          ],
          comp: ['scout', 'scout', 'medium', 'scout']
        },
        normal: {
          map: [
            '........................',
            '........................',
            '..##....BB....BB....##..',
            '..##....BB....BB....##..',
            '........................',
            '....###....SS....###....',
            '....###....SS....###....',
            '........................',
            '..BB..SS........SS..BB..',
            '..BB..SS........SS..BB..',
            '........................',
            '....####...BB...####....',
            '...........BB...........',
            '........................',
            '........................'
          ],
          comp: ['scout', 'scout', 'medium', 'scout', 'medium', 'scout']
        },
        hard: {
          map: [
            '........................',
            '........................',
            '..###...BB....BB...###..',
            '..###...BB....BB...###..',
            '......##........##......',
            '....###....SS....###....',
            '....###....SS....###....',
            '..SS..##........##..SS..',
            '..BB..SS........SS..BB..',
            '..BB..SS........SS..BB..',
            '......##..BBBB..##......',
            '....####...BB...####....',
            '..##......BBBB......##..',
            '........................',
            '........................'
          ],
          comp: ['scout', 'medium', 'scout', 'medium', 'scout', 'heavy', 'scout', 'medium']
        }
      }
    },
    {
      name: '河谷通道',
      start: { x: 480, y: 562 },
      spawns: [
        { x: 60, y: 52, angle: Math.PI / 2 },
        { x: 900, y: 52, angle: Math.PI / 2 },
        { x: 480, y: 50, angle: Math.PI / 2 }
      ],
      maxActive: 3,
      spawnInterval: 2.05,
      seed: 4288,
      variants: {
        easy: {
          map: [
            '........................',
            '........................',
            '..##.......WW.......##..',
            '...........WW...........',
            '...........WW...........',
            '......##........##......',
            '........................',
            '........SS....SS........',
            '...........WW...........',
            '.....##....WW.....##....',
            '...........WW...........',
            '..BB.......WW.......BB..',
            '........................',
            '........................',
            '........................'
          ],
          comp: ['scout', 'medium', 'scout', 'heavy', 'scout', 'medium']
        },
        normal: {
          map: [
            '........................',
            '........................',
            '..###......WW......###..',
            '..###......WW......###..',
            '...........WW...........',
            '..BB..##...WW...##..BB..',
            '........................',
            '........SS....SS........',
            '...........WW...........',
            '..BB...###.WW.###...BB..',
            '...........WW...........',
            '...###.....WW.....###...',
            '........................',
            '........................',
            '........................'
          ],
          comp: ['scout', 'medium', 'scout', 'heavy', 'medium', 'scout', 'medium', 'heavy']
        },
        hard: {
          map: [
            '........................',
            '........................',
            '..####.....WW.....####..',
            '..####.....WW.....####..',
            '......##...WW...##......',
            '..BB..###..WW..###..BB..',
            '....##............##....',
            '....##..SS....SS..##....',
            '....##.....WW.....##....',
            '..BB..####.WW.####..BB..',
            '....##.....WW.....##....',
            '..####.....WW.....####..',
            '........................',
            '........................',
            '........................'
          ],
          comp: ['scout', 'medium', 'heavy', 'scout', 'medium', 'scout', 'heavy', 'medium', 'scout', 'heavy', 'medium']
        }
      }
    },
    {
      name: '钢铁要塞',
      start: { x: 480, y: 562 },
      spawns: [
        { x: 64, y: 54, angle: Math.PI / 2 },
        { x: 896, y: 54, angle: Math.PI / 2 },
        { x: 62, y: 310, angle: 0 },
        { x: 898, y: 310, angle: Math.PI }
      ],
      maxActive: 4,
      spawnInterval: 1.9,
      seed: 4517,
      variants: {
        easy: {
          map: [
            '........................',
            '........................',
            '..##..BB........BB..##..',
            '......BB..####..BB......',
            '..........####..........',
            '....##............##....',
            '........SS....SS........',
            '........................',
            '....WW....####....WW....',
            '....WW............WW....',
            '..........#..#..........',
            '..........####..........',
            '........................',
            '........................',
            '........................'
          ],
          comp: ['scout', 'medium', 'scout', 'heavy', 'scout', 'medium', 'scout']
        },
        normal: {
          map: [
            '........................',
            '........................',
            '..SS..BB........BB..SS..',
            '..SS..BB..####..BB..SS..',
            '..........#SS#..........',
            '..##......#SS#......##..',
            '..##..SS..####..SS..##..',
            '........................',
            '....WW....####....WW....',
            '....WW....#WW#....WW....',
            '..........#WW#..........',
            '..SS......####......SS..',
            '..SS................SS..',
            '........................',
            '........................'
          ],
          comp: ['medium', 'heavy', 'scout', 'heavy', 'medium', 'scout', 'heavy', 'medium', 'heavy', 'medium']
        },
        hard: {
          map: [
            '........................',
            '........................',
            '..SS..BB..####..BB..SS..',
            '..SS..BB..#SS#..BB..SS..',
            '....##....#SS#....##....',
            '..##......#SS#......##..',
            '..##..SS..####..SS..##..',
            '....##..##....##..##....',
            '....WW....####....WW....',
            '..##WW....#WW#....WW##..',
            '....WW....#WW#....WW....',
            '..SS..##..####..##..SS..',
            '..SS..##........##..SS..',
            '........................',
            '........................'
          ],
          comp: ['medium', 'heavy', 'scout', 'medium', 'heavy', 'scout', 'heavy', 'medium', 'heavy', 'scout', 'medium', 'heavy', 'medium']
        }
      }
    }
  ];

  const ENEMY_SPECS = {
    scout: {
      label: '轻型侦察坦克',
      short: '轻型',
      hp: 40,
      speed: 96,
      turnRate: 5.4,
      turretRate: 2.5,
      reload: 1.5,
      damage: 16,
      bulletSpeed: 360,
      score: 100,
      radius: 21.5,
      prefMin: 140,
      prefMax: 265,
      strafe: true,
      lead: 0.55,
      wobble: 0.035,
      jitter: 0.05
    },
    medium: {
      label: '中型坦克',
      short: '中型',
      hp: 80,
      speed: 70,
      turnRate: 3.4,
      turretRate: 1.7,
      reload: 2.05,
      damage: 22,
      bulletSpeed: 400,
      score: 150,
      radius: 25.5,
      prefMin: 130,
      prefMax: 255,
      strafe: true,
      lead: 0.7,
      wobble: 0.025,
      jitter: 0.04
    },
    heavy: {
      label: '重型坦克',
      short: '重型',
      hp: 150,
      speed: 48,
      turnRate: 2.2,
      turretRate: 1.25,
      reload: 2.7,
      damage: 30,
      bulletSpeed: 420,
      score: 250,
      radius: 28,
      prefMin: 105,
      prefMax: 235,
      strafe: false,
      lead: 0.8,
      wobble: 0.02,
      jitter: 0.03
    }
  };

  // 方向键单次转动炮口的角度选项（默认 30°）；Q / E 可连续微调至任意角度
  const TURN_STEP_OPTIONS = [10, 15, 20, 30, 45];
  const TURN_STEP_DEFAULT = 30;

  // 手工设置敌军数量的范围（每关）
  const ENEMY_COUNT_MIN = 1;
  const ENEMY_COUNT_MAX = 30;

  // 三种难度：影响敌军属性、数量节奏、车组数、玩家装填与得分倍率
  const DIFFICULTY_ORDER = ['easy', 'normal', 'hard'];
  const DIFFICULTIES = {
    easy: {
      key: 'easy', label: '简单',
      lives: 5, playerReload: 0.46, scoreMult: 0.8,
      enemyHp: 0.8, enemyDamage: 0.7, enemySpeed: 0.86, enemyReload: 1.35,
      enemyBulletSpeed: 0.88, enemyJitter: 1.35, enemyWobble: 1.4,
      spawnInterval: 1.22, maxActiveDelta: -1
    },
    normal: {
      key: 'normal', label: '中等',
      lives: 3, playerReload: 0.52, scoreMult: 1,
      enemyHp: 1, enemyDamage: 1, enemySpeed: 1, enemyReload: 1,
      enemyBulletSpeed: 1, enemyJitter: 1, enemyWobble: 1,
      spawnInterval: 1, maxActiveDelta: 0
    },
    hard: {
      key: 'hard', label: '困难',
      lives: 2, playerReload: 0.52, scoreMult: 1.5,
      enemyHp: 1.3, enemyDamage: 1.3, enemySpeed: 1.1, enemyReload: 0.78,
      enemyBulletSpeed: 1.1, enemyJitter: 0.7, enemyWobble: 0.7,
      spawnInterval: 0.82, maxActiveDelta: 1
    }
  };

  // 每种坦克的绘制尺寸、配色
  const ART = {
    player: {
      hullL: 46, hullW: 30, treadW: 8.5, treadL: 51, turretR: 15.2, barrelLen: 48, barrelW: 6.2, muzzle: true,
      colors: {
        base: '#5f743c', light: '#90a361', mid: '#4c6031', dark: '#334322', patchA: '#47592d', patchB: '#6d5a39',
        metal: '#2a2d25', metalHi: '#727b6a', accent: '#f1e4c2', outline: '#1a2113', tread: '#22231d', treadHi: '#625f4e'
      }
    },
    scout: {
      hullL: 38, hullW: 24, treadW: 7, treadL: 42, turretR: 12.0, barrelLen: 42, barrelW: 5.2, muzzle: false,
      colors: {
        base: '#68757c', light: '#9aa7ad', mid: '#516067', dark: '#374146', patchA: '#4a5962', patchB: '#7b7466',
        metal: '#2a3034', metalHi: '#7d888d', accent: '#e0502f', outline: '#151a1d', tread: '#22252a', treadHi: '#646a72'
      }
    },
    medium: {
      hullL: 46, hullW: 30, treadW: 8.5, treadL: 51, turretR: 15.2, barrelLen: 48, barrelW: 6.2, muzzle: true,
      colors: {
        base: '#71695d', light: '#a19685', mid: '#595147', dark: '#3c362e', patchA: '#544c41', patchB: '#7f5a3d',
        metal: '#2b2a26', metalHi: '#837f75', accent: '#e65535', outline: '#1c1915', tread: '#23221e', treadHi: '#6a6357'
      }
    },
    heavy: {
      hullL: 54, hullW: 36, treadW: 10, treadL: 60, turretR: 18.2, barrelLen: 56, barrelW: 7.2, muzzle: true,
      colors: {
        base: '#454d51', light: '#7c878c', mid: '#363d41', dark: '#23292c', patchA: '#343b3f', patchB: '#784334',
        metal: '#1e2225', metalHi: '#788287', accent: '#f35a36', outline: '#101417', tread: '#1c1f22', treadHi: '#5f666b'
      }
    }
  };

  /* ========================================================================
     3. 音效引擎（Web Audio 实时合成）
     ======================================================================== */

  const Sfx = (() => {
    let actx = null;
    let master = null;
    let noiseBuf = null;
    let engineGain = null;
    let engineOsc = null;
    let engineReady = false;
    let eng = null;            // 引擎与履带节点集合
    let musicBus = null;       // 背景音乐子总线（独立增益，便于淡入淡出与暂停闪避）
    let musicOn = false;
    let musicTimer = null;
    let musicNext = 0;
    let musicStep = 0;
    let musicDuck = 1;
    let muted = false;
    try {
      muted = localStorage.getItem('tk-muted') === '1';
    } catch (e) { /* 忽略本地存储不可用 */ }

    const stats = {
      fire: 0, enemyFire: 0, hit: 0, steel: 0, brick: 0, brickBreak: 0, explosion: 0,
      reload: 0, empty: 0, spawn: 0, clear: 0, victory: 0, defeat: 0, engineUpdates: 0,
      musicStarts: 0, musicStops: 0, musicSteps: 0
    };
    const api = { stats };

    function init() {
      if (actx) {
        if (actx.state === 'suspended') {
          const p = actx.resume();
          if (p && p.catch) p.catch(() => {});
        }
        return true;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      try {
        actx = new AC();
        master = actx.createGain();
        master.gain.value = muted ? 0 : 0.9;
        if (actx.createDynamicsCompressor) {
          const comp = actx.createDynamicsCompressor();
          comp.threshold.value = -15;
          comp.knee.value = 18;
          comp.ratio.value = 6;
          comp.attack.value = 0.002;
          comp.release.value = 0.2;
          master.connect(comp);
          comp.connect(actx.destination);
        } else {
          master.connect(actx.destination);
        }

        const len = Math.floor(actx.sampleRate * 1.5);
        noiseBuf = actx.createBuffer(1, len, actx.sampleRate);
        const data = noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

        // —— 引擎与履带：柴油机多谐波轰鸣 + 燃烧噪声 → 软削波 → 低通 → 脉动调制 ——
        engineGain = actx.createGain();
        engineGain.gain.value = 0;

        const engineMix = actx.createGain();
        engineMix.gain.value = 0.5;

        engineOsc = actx.createOscillator();
        engineOsc.type = 'sawtooth';
        engineOsc.frequency.value = 34;
        engineOsc.connect(engineMix);

        const engSub = actx.createOscillator();
        engSub.type = 'triangle';
        engSub.frequency.value = 17;
        const engSubG = actx.createGain();
        engSubG.gain.value = 0.75;
        engSub.connect(engSubG);
        engSubG.connect(engineMix);

        const engHarm = actx.createOscillator();
        engHarm.type = 'square';
        engHarm.frequency.value = 51;
        const engHarmG = actx.createGain();
        engHarmG.gain.value = 0.22;
        engHarm.connect(engHarmG);
        engHarmG.connect(engineMix);

        // 排气噪声：给柴油机增加粗糙的燃烧噪声质感
        const exSrc = actx.createBufferSource();
        exSrc.buffer = noiseBuf;
        exSrc.loop = true;
        const exFilter = actx.createBiquadFilter();
        exFilter.type = 'bandpass';
        exFilter.frequency.value = 140;
        exFilter.Q.value = 0.8;
        const exGain = actx.createGain();
        exGain.gain.value = 0.9;
        exSrc.connect(exFilter);
        exFilter.connect(exGain);
        exGain.connect(engineMix);

        const engShaper = actx.createWaveShaper();
        engShaper.curve = shaperCurve(0.7);
        engShaper.oversample = '2x';
        const engFilter = actx.createBiquadFilter();
        engFilter.type = 'lowpass';
        engFilter.frequency.value = 240;
        engFilter.Q.value = 1.2;
        engineMix.connect(engShaper);
        engShaper.connect(engFilter);

        // 柴油机“突突”脉动：锯齿波 LFO 调制输出增益
        const engTrem = actx.createGain();
        engTrem.gain.value = 0.72;
        const engLfo = actx.createOscillator();
        engLfo.type = 'sawtooth';
        engLfo.frequency.value = 17;
        const engLfoG = actx.createGain();
        engLfoG.gain.value = 0.28;
        engLfo.connect(engLfoG);
        engLfoG.connect(engTrem.gain);
        engFilter.connect(engTrem);
        engTrem.connect(engineGain);
        engineGain.connect(master);

        // 履带与负重轮：高通 / 带通噪声 + 随履带节距的节律颤音，仅行驶时出声
        const trSrc = actx.createBufferSource();
        trSrc.buffer = noiseBuf;
        trSrc.loop = true;
        const trHp = actx.createBiquadFilter();
        trHp.type = 'highpass';
        trHp.frequency.value = 320;
        const trBp = actx.createBiquadFilter();
        trBp.type = 'bandpass';
        trBp.frequency.value = 1150;
        trBp.Q.value = 1.1;
        const trTrem = actx.createGain();
        trTrem.gain.value = 0.5;
        const trLfo = actx.createOscillator();
        trLfo.type = 'sawtooth';
        trLfo.frequency.value = 14;
        const trLfoG = actx.createGain();
        trLfoG.gain.value = 0.45;
        trLfo.connect(trLfoG);
        trLfoG.connect(trTrem.gain);
        const trGain = actx.createGain();
        trGain.gain.value = 0;
        trSrc.connect(trHp);
        trHp.connect(trBp);
        trBp.connect(trTrem);
        trTrem.connect(trGain);
        trGain.connect(master);

        eng = {
          sub: engSub, harm: engHarm, filter: engFilter, lfo: engLfo,
          trackBp: trBp, trackLfo: trLfo, trackGain: trGain
        };

        engineOsc.start();
        engSub.start();
        engHarm.start();
        exSrc.start();
        engLfo.start();
        trSrc.start();
        trLfo.start();
        engineReady = true;

        // 背景音乐子总线：所有音乐音符先汇入这里，再经专用压缩器送入 master
        musicBus = actx.createGain();
        musicBus.gain.value = 0;
        if (actx.createDynamicsCompressor) {
          const mcomp = actx.createDynamicsCompressor();
          mcomp.threshold.value = -18;
          mcomp.knee.value = 10;
          mcomp.ratio.value = 4;
          mcomp.attack.value = 0.004;
          mcomp.release.value = 0.2;
          musicBus.connect(mcomp);
          mcomp.connect(master);
        } else {
          musicBus.connect(master);
        }

        if (actx.state === 'suspended') {
          const p = actx.resume();
          if (p && p.catch) p.catch(() => {});
        }
        return true;
      } catch (err) {
        actx = null;
        engineReady = false;
        return false;
      }
    }

    function env(g, t, peak, attack, dur) {
      const a = Math.min(attack, dur * 0.45);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.max(0.003, a));
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, 0.03));
    }

    function noise(o) {
      if (!actx || !noiseBuf) return;
      const dur = o.dur || 0.2;
      const t = actx.currentTime + (o.delay || 0);
      const src = actx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = actx.createBiquadFilter();
      f.type = o.type || 'lowpass';
      f.Q.value = o.q === undefined ? 0.8 : o.q;
      f.frequency.setValueAtTime(Math.max(30, o.freq || 1000), t);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + dur);
      const g = actx.createGain();
      g.gain.value = 0;
      env(g, t, o.gain === undefined ? 0.3 : o.gain, o.attack || 0.003, dur);
      src.connect(f);
      f.connect(g);
      g.connect(master);
      src.start(t, Math.random() * 0.7);
      src.stop(t + dur + 0.08);
    }

    function tone(o) {
      if (!actx) return;
      const dur = o.dur || 0.2;
      const t = actx.currentTime + (o.delay || 0);
      const osc = actx.createOscillator();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(o.freq, t);
      if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + dur);
      const g = actx.createGain();
      g.gain.value = 0;
      env(g, t, o.gain === undefined ? 0.2 : o.gain, o.attack || 0.003, dur);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.08);
    }

    // —— 炮击 / 命中音效专用合成工具 ——
    // 非线性软削波曲线：模拟炮口冲击波的空气过载与装甲受击的瞬态失真
    const shaperCurves = Object.create(null);
    function shaperCurve(drive) {
      const key = drive.toFixed(2);
      if (shaperCurves[key]) return shaperCurves[key];
      const n = 2048;
      const curve = new Float32Array(n);
      const k = 1 + drive * 2.5;
      const norm = Math.tanh(k);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.tanh(x * k) / norm;
      }
      shaperCurves[key] = curve;
      return curve;
    }

    // 自由包络噪声层：支持亚毫秒起音、短暂保持、扫频与可选的软削波失真
    function burst(o) {
      if (!actx || !noiseBuf) return;
      const dur = o.dur || 0.2;
      const t = actx.currentTime + (o.delay || 0);
      const src = actx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = actx.createBiquadFilter();
      f.type = o.type || 'lowpass';
      f.Q.value = o.q === undefined ? 0.8 : o.q;
      f.frequency.setValueAtTime(Math.max(30, o.freq || 1000), t);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + dur);
      const g = actx.createGain();
      g.gain.value = 0;
      const peak = o.gain === undefined ? 0.3 : o.gain;
      const attack = Math.max(0.0005, Math.min(o.attack === undefined ? 0.002 : o.attack, dur * 0.45));
      const hold = Math.min(Math.max(o.hold || 0, 0), dur * 0.5);
      const total = Math.max(dur, attack + hold + 0.02);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      if (hold > 0) {
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * (o.holdLevel === undefined ? 0.6 : o.holdLevel)), t + attack + hold);
      }
      g.gain.exponentialRampToValueAtTime(0.0001, t + total);
      src.connect(f);
      let tail = f;
      if (o.drive) {
        const ws = actx.createWaveShaper();
        ws.curve = shaperCurve(o.drive);
        ws.oversample = '2x';
        f.connect(ws);
        tail = ws;
      }
      tail.connect(g);
      g.connect(master);
      src.start(t, Math.random() * 0.7);
      src.stop(t + total + 0.1);
    }

    // 自由包络振荡器层：亚毫秒起音，用于金属模态共振与低频炮声
    function ring(o) {
      if (!actx) return;
      const dur = o.dur || 0.2;
      const t = actx.currentTime + (o.delay || 0);
      const osc = actx.createOscillator();
      osc.type = o.type || 'sine';
      osc.frequency.setValueAtTime(Math.max(20, o.freq), t);
      if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(15, o.freqEnd), t + dur);
      const g = actx.createGain();
      g.gain.value = 0;
      const peak = o.gain === undefined ? 0.2 : o.gain;
      const attack = Math.max(0.0005, Math.min(o.attack === undefined ? 0.001 : o.attack, dur * 0.45));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + dur + 0.1);
    }

    function jingle(notes, type, gain) {
      if (!actx) return;
      notes.forEach((n, i) => {
        tone({
          freq: n[0],
          dur: n[1] || 0.22,
          type: type || 'triangle',
          gain: gain === undefined ? 0.11 : gain,
          delay: n[2] !== undefined ? n[2] : i * 0.13,
          attack: 0.008
        });
      });
    }

    api.unlock = () => init();
    api.isMuted = () => muted;

    api.setMuted = (m) => {
      init();
      muted = !!m;
      if (actx && master) master.gain.setTargetAtTime(muted ? 0 : 0.9, actx.currentTime, 0.02);
      try {
        localStorage.setItem('tk-muted', muted ? '1' : '0');
      } catch (e) { /* 忽略 */ }
    };

    api.toggleMute = () => {
      init();
      api.setMuted(!muted);
      return muted;
    };

    // 主炮 / 敌方火炮：炮口爆裂瞬态 + 过载失真的爆轰主体 + 低频冲击波 + 远场回响 + 炮闩机械声
    api.fire = (isPlayer = true, kind = 'player') => {
      if (!actx) return;
      stats[isPlayer ? 'fire' : 'enemyFire']++;
      const heavy = kind === 'heavy';
      const light = kind === 'scout';
      const g = isPlayer ? 0.92 : heavy ? 0.42 : light ? 0.36 : 0.48;
      const p = light ? 1.26 : heavy ? 0.8 : 1;        // 口径音高系数：轻坦更高更脆，重坦更低沉
      const len = light ? 0.78 : heavy ? 1.28 : 1;      // 低鸣与回响长度系数

      // 1) 炮口爆裂瞬态：极短的高频“咔”声（弹丸出膛瞬间的激波）
      burst({ dur: 0.035, gain: 0.5 * g, type: 'highpass', freq: 2600 * p, q: 0.5, attack: 0.0005 });
      burst({ dur: 0.075, gain: 0.42 * g, type: 'bandpass', freq: 1500 * p, freqEnd: 520 * p, q: 0.8, attack: 0.0007, delay: 0.002 });

      // 2) 爆轰主体：宽带噪声快速衰减并叠加软削波过载，形成粗糙的“轰”声
      burst({ dur: 0.5 * len, gain: 0.62 * g, type: 'lowpass', freq: 3400 * p, freqEnd: 170 * p, q: 0.9, attack: 0.0012, hold: 0.018, holdLevel: 0.72, drive: 0.55 });
      burst({ dur: 0.22 * len, gain: 0.34 * g, type: 'bandpass', freq: 560 * p, freqEnd: 210 * p, q: 0.9, attack: 0.0018, drive: 0.35 });

      // 3) 低频冲击波：下滑音高的次低频，负责胸腔般的“沉”感
      ring({ freq: 148 * p, freqEnd: 38 * p, dur: 0.58 * len, type: 'sine', gain: 0.72 * g, attack: 0.002 });
      ring({ freq: 82 * p, freqEnd: 28 * p, dur: 0.46 * len, type: 'triangle', gain: 0.42 * g, attack: 0.004 });
      ring({ freq: 46, freqEnd: 21, dur: 0.72 * len, type: 'sine', gain: 0.38 * g, attack: 0.006, delay: 0.012 });

      // 4) 远场回响：延迟到达的低通噪声，模拟山谷 / 建筑群之间的余响
      burst({ dur: 0.85 * len, gain: 0.16 * g, type: 'lowpass', freq: 680, freqEnd: 120, q: 0.6, delay: 0.15, attack: 0.028 });
      burst({ dur: 1.15 * len, gain: 0.1 * g, type: 'lowpass', freq: 430, freqEnd: 85, q: 0.5, delay: 0.38, attack: 0.06 });
      burst({ dur: 0.07, gain: 0.14 * g, type: 'bandpass', freq: 900 * p, freqEnd: 320 * p, q: 0.7, delay: 0.27, attack: 0.003 });

      // 5) 炮闩与复进机机械声：开火后短暂延迟的金属撞击
      burst({ dur: 0.032, gain: 0.12 * g, type: 'bandpass', freq: 2400 * p, freqEnd: 1150 * p, q: 1.7, delay: 0.065, attack: 0.0008 });
      ring({ freq: 1720 * p, freqEnd: 1240 * p, dur: 0.065, type: 'triangle', gain: 0.05 * g, delay: 0.07, attack: 0.001 });
    };

    // 命中装甲：撞击瞬态爆裂 + 不和谐模态的金属铿锵 + 车体低频闷响 + 碎屑颤动
    api.hit = (isPlayerHit = false) => {
      if (!actx) return;
      stats.hit++;
      const p = (isPlayerHit ? 0.9 : 1.05) * (0.96 + Math.random() * 0.08);
      const g = isPlayerHit ? 1.05 : 0.85;
      const ringScale = isPlayerHit ? 1.4 : 1;

      // 1) 撞击瞬态：极短的宽带“铛”爆裂声
      burst({ dur: 0.022, gain: 0.46 * g, type: 'highpass', freq: 2800 * p, q: 0.6, attack: 0.0005 });
      burst({ dur: 0.06, gain: 0.42 * g, type: 'bandpass', freq: 1650 * p, freqEnd: 680 * p, q: 0.85, attack: 0.0007, delay: 0.002 });

      // 2) 金属模态共振：一组非整数倍的衰减正弦，高次模态衰减更快
      const base = 352 * p;
      const modes = [
        [1.00, 0.4, 0.3, 'triangle'],
        [1.58, 0.34, 0.26, 'sine'],
        [2.31, 0.27, 0.22, 'sine'],
        [3.17, 0.22, 0.17, 'triangle'],
        [4.05, 0.17, 0.13, 'sine'],
        [5.42, 0.14, 0.1, 'sine'],
        [6.75, 0.11, 0.08, 'sine'],
        [9.10, 0.085, 0.06, 'sine'],
        [11.3, 0.06, 0.05, 'sine']
      ];
      for (let i = 0; i < modes.length; i++) {
        const m = modes[i];
        ring({
          freq: base * m[0],
          freqEnd: base * m[0] * (0.97 + Math.random() * 0.02 - i * 0.002),
          dur: m[1] * ringScale,
          type: m[3],
          gain: m[2] * g,
          delay: i * 0.0007,
          attack: 0.0007
        });
      }

      // 3) 车体闷响：冲击能量传入车体的低频“咚”与失真噪声
      ring({ freq: 124 * p, freqEnd: 42, dur: 0.26 * ringScale, type: 'sine', gain: 0.62 * g, attack: 0.0015 });
      ring({ freq: 66 * p, freqEnd: 29, dur: 0.34, type: 'triangle', gain: 0.34 * g, attack: 0.003 });
      burst({ dur: 0.2, gain: 0.32 * g, type: 'lowpass', freq: 820, freqEnd: 150, q: 0.7, attack: 0.0015, drive: 0.45 });

      // 4) 装甲碎屑与零件颤动：延迟到达的细碎高频金属噪声
      burst({ dur: 0.065, gain: 0.12 * g, type: 'bandpass', freq: 3200 * p, freqEnd: 1500 * p, q: 1.4, delay: 0.028 + Math.random() * 0.02, attack: 0.001 });
      burst({ dur: 0.055, gain: 0.07 * g, type: 'highpass', freq: 2200, delay: 0.085 + Math.random() * 0.035, attack: 0.002 });
      ring({ freq: 2380 * p, freqEnd: 1850 * p, dur: 0.12, type: 'triangle', gain: 0.055 * g, delay: 0.042, attack: 0.001 });

      if (isPlayerHit) {
        // 玩家中弹：车体钢板更厚，低频更重，叠加一层刮擦感失真
        burst({ dur: 0.16, gain: 0.24, type: 'bandpass', freq: 1150, freqEnd: 380, q: 0.7, delay: 0.012, attack: 0.001, drive: 0.5 });
        ring({ freq: 1980 * p, freqEnd: 1080 * p, dur: 0.24, type: 'sawtooth', gain: 0.05, delay: 0.016, attack: 0.001 });
      }
    };

    // 命中钢板 / 跳弹：撞击瞬态 + 钢板非谐波模态 + 向下滑音的跳弹尖啸 + 轻微闷响
    api.steel = () => {
      if (!actx) return;
      stats.steel++;
      const p = 0.95 + Math.random() * 0.1;
      burst({ dur: 0.02, gain: 0.3, type: 'highpass', freq: 3600, q: 0.6, attack: 0.0005 });
      burst({ dur: 0.05, gain: 0.16, type: 'bandpass', freq: 2600, freqEnd: 1300, q: 1.2, attack: 0.001, delay: 0.02 });
      const base = 1180 * p;
      const modes = [
        [1.00, 0.32, 0.2, 'triangle'],
        [1.47, 0.26, 0.16, 'sine'],
        [2.09, 0.22, 0.12, 'sine'],
        [2.93, 0.18, 0.09, 'sine'],
        [3.88, 0.14, 0.065, 'sine'],
        [5.13, 0.1, 0.045, 'sine']
      ];
      for (let i = 0; i < modes.length; i++) {
        const m = modes[i];
        ring({ freq: base * m[0], freqEnd: base * m[0] * (0.985 - i * 0.004), dur: m[1], type: m[3], gain: m[2], delay: i * 0.0006, attack: 0.0006 });
      }
      ring({ freq: 3100 * p, freqEnd: 1250 * p, dur: 0.3, type: 'sine', gain: 0.085, attack: 0.002, delay: 0.012 });
      ring({ freq: 4650 * p, freqEnd: 2400 * p, dur: 0.2, type: 'triangle', gain: 0.04, attack: 0.002, delay: 0.012 });
      ring({ freq: 150, freqEnd: 62, dur: 0.15, type: 'sine', gain: 0.2, attack: 0.002 });
    };

    // 命中砖墙 / 砖墙崩塌
    api.brick = (shatter = false) => {
      if (!actx) return;
      stats.brick++;
      if (shatter) stats.brickBreak++;
      noise({ dur: 0.16, gain: 0.36, type: 'bandpass', freq: 560, freqEnd: 240, q: 0.7, attack: 0.002 });
      tone({ freq: 96, freqEnd: 45, dur: 0.14, type: 'sine', gain: 0.34, attack: 0.002 });
      if (shatter) {
        noise({ dur: 0.2, gain: 0.3, type: 'lowpass', freq: 900, freqEnd: 180, delay: 0.03, attack: 0.003 });
        noise({ dur: 0.12, gain: 0.18, type: 'bandpass', freq: 1300, freqEnd: 500, q: 1.1, delay: 0.09 });
        noise({ dur: 0.1, gain: 0.12, type: 'bandpass', freq: 800, q: 1, delay: 0.17 });
      }
    };

    api.explosion = (big = true) => {
      if (!actx) return;
      stats.explosion++;
      noise({ dur: big ? 1.0 : 0.7, gain: 0.85, type: 'lowpass', freq: 1700, freqEnd: 65, q: 0.6, attack: 0.005 });
      noise({ dur: 0.26, gain: 0.42, type: 'highpass', freq: 1100, attack: 0.002 });
      tone({ freq: 112, freqEnd: 27, dur: big ? 0.85 : 0.55, type: 'sine', gain: 0.9, attack: 0.004 });
      tone({ freq: 62, freqEnd: 24, dur: big ? 0.68 : 0.42, type: 'triangle', gain: 0.5, attack: 0.008 });
      for (let i = 0; i < 3; i++) {
        noise({ dur: 0.13, gain: 0.22, type: 'bandpass', freq: 1500 - i * 320, freqEnd: 500, q: 0.9, delay: 0.09 + i * 0.09 + Math.random() * 0.04, attack: 0.002 });
      }
    };

    api.reload = () => {
      if (!actx) return;
      stats.reload++;
      tone({ freq: 720, freqEnd: 940, dur: 0.055, type: 'triangle', gain: 0.055, attack: 0.002 });
      noise({ dur: 0.025, gain: 0.06, type: 'highpass', freq: 3200, attack: 0.001 });
    };

    api.empty = () => {
      if (!actx) return;
      stats.empty++;
      noise({ dur: 0.03, gain: 0.07, type: 'highpass', freq: 2600, attack: 0.001 });
      tone({ freq: 190, freqEnd: 140, dur: 0.04, type: 'triangle', gain: 0.05, attack: 0.001 });
    };

    api.spawn = () => {
      if (!actx) return;
      stats.spawn++;
      tone({ freq: 170, freqEnd: 420, dur: 0.32, type: 'triangle', gain: 0.06, attack: 0.02 });
      noise({ dur: 0.35, gain: 0.08, type: 'bandpass', freq: 500, freqEnd: 1800, q: 0.8, attack: 0.04 });
    };

    api.ui = () => {
      if (!actx) return;
      tone({ freq: 520, freqEnd: 640, dur: 0.06, type: 'triangle', gain: 0.045, attack: 0.002 });
    };

    api.stageClear = () => {
      if (!actx) return;
      stats.clear++;
      jingle([[392, 0.26, 0], [523.25, 0.26, 0.13], [659.25, 0.28, 0.26], [783.99, 0.5, 0.39]], 'triangle', 0.12);
      tone({ freq: 196, dur: 0.7, type: 'sine', gain: 0.07, delay: 0.39, attack: 0.02 });
    };

    api.victory = () => {
      if (!actx) return;
      stats.victory++;
      jingle([[392, 0.26, 0], [523.25, 0.26, 0.15], [659.25, 0.28, 0.3], [783.99, 0.28, 0.45], [1046.5, 0.75, 0.6]], 'triangle', 0.12);
      tone({ freq: 130.81, dur: 1.1, type: 'sine', gain: 0.1, delay: 0.6, attack: 0.02 });
      tone({ freq: 196, dur: 1.1, type: 'triangle', gain: 0.08, delay: 0.6, attack: 0.02 });
    };

    api.defeat = () => {
      if (!actx) return;
      stats.defeat++;
      jingle([[246.94, 0.36, 0], [207.65, 0.36, 0.24], [164.81, 0.42, 0.48], [123.47, 0.7, 0.74]], 'sawtooth', 0.055);
      jingle([[123.47, 0.5, 0], [103.83, 0.5, 0.24], [82.41, 0.8, 0.48]], 'sine', 0.12);
    };

    // 引擎与履带：level 1 = 行驶，0.42 = 怠速，0 = 熄火/暂停
    api.setEngine = (level, moving) => {
      if (!actx || !engineReady || !eng) return;
      stats.engineUpdates++;
      const t = actx.currentTime;
      const active = level > 0.05;
      const drive = active && !!moving;
      const gainTarget = !active ? 0 : drive ? 0.072 : 0.033;
      const freqTarget = !active ? 24 : drive ? 52 : 35;
      const filterTarget = !active ? 180 : drive ? 520 : 300;
      engineGain.gain.setTargetAtTime(gainTarget, t, 0.12);
      engineOsc.frequency.setTargetAtTime(freqTarget, t, 0.16);
      eng.sub.frequency.setTargetAtTime(freqTarget * 0.5, t, 0.16);
      eng.harm.frequency.setTargetAtTime(freqTarget * 1.5, t, 0.16);
      eng.lfo.frequency.setTargetAtTime(freqTarget * 0.5, t, 0.16);
      eng.filter.frequency.setTargetAtTime(filterTarget, t, 0.16);
      eng.trackGain.gain.setTargetAtTime(drive ? 0.054 : 0, t, 0.09);
      eng.trackLfo.frequency.setTargetAtTime(drive ? 15 : 10, t, 0.12);
    };

    /* ========================================================================
       背景音乐：d 小调军乐律动（104 BPM，16 小节无缝循环，全部 Web Audio 实时合成）
       ======================================================================== */
    const MUSIC_BPM = 104;
    const MUSIC_STEP_DUR = 60 / MUSIC_BPM / 4;
    const MUSIC_BARS = 16;
    const MUSIC_TOTAL_STEPS = MUSIC_BARS * 16;
    const MUSIC_BAR_DUR = MUSIC_STEP_DUR * 16;
    const MUSIC_BASE_GAIN = 0.34;
    // 两段各 8 小节的和声进行：A 段与 B 段均以属和弦 A 收束，循环衔接自然
    const MUSIC_BAR_ROOTS = [38, 38, 34, 36, 38, 41, 43, 45, 38, 34, 41, 36, 38, 34, 43, 45];
    const MUSIC_BAR_MINOR = [true, true, false, false, true, false, true, false, true, false, false, false, true, false, true, false];
    // 每小节主旋律：[16 分音符步进, MIDI 音高, 时值（秒）]
    const MUSIC_LEAD = [
      [[0, 62, 0.32], [6, 65, 0.24], [8, 69, 0.42], [14, 67, 0.2]],
      [[0, 65, 0.26], [4, 64, 0.22], [8, 62, 0.5]],
      [[0, 65, 0.3], [6, 70, 0.24], [8, 69, 0.35], [12, 65, 0.22]],
      [[0, 64, 0.3], [6, 67, 0.24], [8, 72, 0.45], [14, 67, 0.2]],
      [[0, 69, 0.3], [6, 74, 0.26], [8, 72, 0.32], [12, 69, 0.26]],
      [[0, 65, 0.3], [4, 69, 0.24], [8, 72, 0.42], [14, 69, 0.2]],
      [[0, 67, 0.3], [6, 70, 0.24], [8, 74, 0.36], [12, 70, 0.22]],
      [[0, 69, 0.34], [4, 73, 0.3], [8, 76, 0.5]],
      [[0, 74, 0.28], [4, 72, 0.2], [6, 69, 0.2], [8, 65, 0.24], [12, 69, 0.3]],
      [[0, 70, 0.3], [4, 74, 0.22], [6, 72, 0.2], [8, 70, 0.26], [12, 65, 0.24]],
      [[0, 69, 0.28], [4, 72, 0.2], [6, 77, 0.24], [8, 76, 0.22], [12, 72, 0.28]],
      [[0, 67, 0.28], [4, 72, 0.22], [6, 76, 0.24], [8, 74, 0.22], [12, 67, 0.28]],
      [[0, 74, 0.3], [4, 77, 0.22], [8, 76, 0.26], [10, 74, 0.22], [12, 69, 0.3]],
      [[0, 70, 0.3], [4, 74, 0.22], [8, 72, 0.24], [10, 70, 0.22], [12, 65, 0.3]],
      [[0, 67, 0.28], [4, 70, 0.22], [8, 74, 0.26], [10, 72, 0.22], [12, 70, 0.26]],
      [[0, 69, 0.3], [4, 73, 0.24], [8, 76, 0.32], [12, 73, 0.24]]
    ];
    const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

    // 音乐专用振荡器：绝对时间调度，输出到音乐子总线
    function mTone(o) {
      if (!actx || !musicBus) return;
      const dur = o.dur || 0.2;
      const t = o.time;
      const osc = actx.createOscillator();
      osc.type = o.type || 'triangle';
      osc.frequency.setValueAtTime(o.freq, t);
      if (o.freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + dur);
      if (o.detune) osc.detune.value = o.detune;
      const g = actx.createGain();
      g.gain.value = 0;
      const peak = o.gain === undefined ? 0.1 : o.gain;
      const attack = Math.max(0.001, Math.min(o.attack === undefined ? 0.006 : o.attack, dur * 0.5));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      if (o.sustain) {
        // 持续音：保持到 dur × sustain 再释放，用于和声铺底
        const relAt = Math.max(t + attack + 0.02, t + dur * o.sustain);
        g.gain.setValueAtTime(Math.max(0.0002, peak), relAt);
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.03));
      } else {
        g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
      }
      let tail = osc;
      if (o.filter) {
        const f = actx.createBiquadFilter();
        f.type = o.filter;
        f.Q.value = o.q === undefined ? 0.8 : o.q;
        f.frequency.setValueAtTime(Math.max(30, o.cutoff || 1200), t);
        if (o.cutoffEnd) f.frequency.exponentialRampToValueAtTime(Math.max(30, o.cutoffEnd), t + dur);
        osc.connect(f);
        tail = f;
      }
      tail.connect(g);
      g.connect(musicBus);
      osc.start(t);
      osc.stop(t + dur + 0.06);
    }

    // 音乐专用噪声：绝对时间调度，输出到音乐子总线
    function mNoise(o) {
      if (!actx || !noiseBuf || !musicBus) return;
      const dur = o.dur || 0.1;
      const t = o.time;
      const src = actx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = actx.createBiquadFilter();
      f.type = o.type || 'highpass';
      f.Q.value = o.q === undefined ? 0.8 : o.q;
      f.frequency.setValueAtTime(Math.max(30, o.freq || 2000), t);
      if (o.freqEnd) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.freqEnd), t + dur);
      const g = actx.createGain();
      g.gain.value = 0;
      const peak = o.gain === undefined ? 0.1 : o.gain;
      const attack = Math.max(0.001, Math.min(o.attack === undefined ? 0.003 : o.attack, dur * 0.5));
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + 0.02));
      src.connect(f);
      f.connect(g);
      g.connect(musicBus);
      src.start(t, Math.random() * 0.7);
      src.stop(t + dur + 0.06);
    }

    // 乐器层
    function musicKick(t, accent) {
      mTone({ time: t, freq: 122, freqEnd: 42, dur: 0.2, type: 'sine', gain: 0.15 * accent, attack: 0.003 });
      mNoise({ time: t, dur: 0.05, type: 'lowpass', freq: 720, freqEnd: 160, gain: 0.055 * accent, attack: 0.002 });
    }
    function musicSnare(t, level) {
      mNoise({ time: t, dur: 0.115, type: 'bandpass', freq: 1850, freqEnd: 1250, q: 0.7, gain: 0.075 * level, attack: 0.002 });
      mNoise({ time: t, dur: 0.045, type: 'highpass', freq: 4200, gain: 0.03 * level, attack: 0.002 });
      mTone({ time: t, freq: 205, freqEnd: 150, dur: 0.07, type: 'triangle', gain: 0.04 * level, attack: 0.002 });
    }
    function musicHat(t, level) {
      mNoise({ time: t, dur: 0.028, type: 'highpass', freq: 6200, gain: 0.032 * level, attack: 0.002 });
    }
    function musicTom(t, freq, level) {
      mTone({ time: t, freq: freq, freqEnd: freq * 0.62, dur: 0.18, type: 'sine', gain: 0.11 * level, attack: 0.003 });
      mNoise({ time: t, dur: 0.04, type: 'lowpass', freq: 500, freqEnd: 140, gain: 0.035 * level, attack: 0.002 });
    }
    function musicBass(t, midi, accent) {
      mTone({ time: t, freq: midiToFreq(midi), dur: 0.19, type: 'sawtooth', gain: 0.15 * accent, attack: 0.005, filter: 'lowpass', cutoff: 460, cutoffEnd: 260, q: 1.2 });
    }
    function musicPad(t, midi, dur, gain) {
      mTone({ time: t, freq: midiToFreq(midi), dur: dur, type: 'triangle', gain: gain, attack: 0.16, sustain: 0.8, filter: 'lowpass', cutoff: 760, q: 0.6 });
      mTone({ time: t, freq: midiToFreq(midi), dur: dur, type: 'sawtooth', gain: gain * 0.3, attack: 0.2, sustain: 0.8, filter: 'lowpass', cutoff: 520, q: 0.5, detune: 6 });
    }
    function musicLead(t, midi, dur) {
      mTone({ time: t, freq: midiToFreq(midi), dur: dur, type: 'sawtooth', gain: 0.07, attack: 0.014, filter: 'lowpass', cutoff: 1650, cutoffEnd: 850, q: 1.1 });
      mTone({ time: t, freq: midiToFreq(midi - 12), dur: dur, type: 'triangle', gain: 0.035, attack: 0.014 });
    }

    // 单个 16 分音符步进的编曲
    function scheduleMusicStep(step, t) {
      const bar = Math.floor(step / 16) % MUSIC_BARS;
      const s = step % 16;
      const root = MUSIC_BAR_ROOTS[bar];
      const minor = MUSIC_BAR_MINOR[bar];
      const sectionB = bar >= 8;
      const fillBar = bar === 7 || bar === 15;

      // 和声铺底：每小节起始处的四音持续和弦（略微越过小节线交叉淡入淡出）
      if (s === 0) {
        const chord = [root + 12, root + 19, root + 24, root + 24 + (minor ? 3 : 4)];
        for (let i = 0; i < chord.length; i++) musicPad(t, chord[i], MUSIC_BAR_DUR * 1.04, i === 0 ? 0.034 : 0.026);
      }

      // 行进贝斯：八分音符，第 6 / 14 步跳高八度
      if (s % 2 === 0) {
        const octave = (s === 6 || s === 14) ? 12 : 0;
        const accent = (s === 0 || s === 8) ? 1 : 0.7;
        musicBass(t, root + octave, accent);
      }

      // 鼓组：底鼓 1 / 3 拍，军鼓 2 / 4 拍加弱拍鬼音，踩镲八分（B 段加入十六分）
      if (s === 0 || s === 8) musicKick(t, s === 0 ? 1 : 0.86);
      else if (s === 14 && (bar % 2 === 1) && !fillBar) musicKick(t, 0.5);

      if (!fillBar && (s === 4 || s === 12)) musicSnare(t, 1);
      else if (s === 7 || (s === 15 && !fillBar)) musicSnare(t, 0.26);

      if (s % 2 === 0) musicHat(t, (s % 4 === 0) ? 0.72 : 1);
      else if (sectionB) musicHat(t, 0.45);

      // 第 8 / 16 小节末尾的落地通鼓过门
      if (fillBar && s >= 12) {
        const seq = [170, 138, 112, 92];
        musicTom(t, seq[s - 12], (s - 11) * 0.28 + 0.15);
      }

      // 主旋律（铜管质感）
      const lead = MUSIC_LEAD[bar];
      for (let i = 0; i < lead.length; i++) {
        if (lead[i][0] === s) musicLead(t, lead[i][1], lead[i][2]);
      }
    }

    // 前瞻调度器：每 45ms 检查一次，提前 0.3s 排入音符
    function musicScheduler() {
      if (!musicOn || !actx || !musicBus) return;
      const now = actx.currentTime;
      if (musicNext < now - 0.05) musicNext = now + 0.04;   // 后台节流后避免补播积压音符
      while (musicNext < now + 0.3) {
        scheduleMusicStep(musicStep, musicNext);
        musicStep = (musicStep + 1) % MUSIC_TOTAL_STEPS;
        musicNext += MUSIC_STEP_DUR;
        stats.musicSteps++;
      }
    }

    function applyMusicGain() {
      if (!actx || !musicBus) return;
      const g = musicBus.gain;
      const now = actx.currentTime;
      const target = musicOn ? MUSIC_BASE_GAIN * musicDuck : 0;
      if (typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(now);
      else {
        g.cancelScheduledValues(now);
        g.setValueAtTime(g.value, now);
      }
      g.setTargetAtTime(target, now, musicOn ? 0.22 : 0.1);
    }

    api.startMusic = () => {
      init();
      if (!actx || !musicBus) return;
      musicDuck = 1;
      if (musicOn) { applyMusicGain(); return; }
      stats.musicStarts++;
      musicOn = true;
      musicStep = 0;
      const now = actx.currentTime;
      musicBus.gain.cancelScheduledValues(now);
      musicBus.gain.setValueAtTime(0, now);
      musicNext = now + 0.08;
      applyMusicGain();
      musicScheduler();
      musicTimer = setInterval(musicScheduler, 45);
    };

    api.stopMusic = () => {
      if (!musicOn) return;
      stats.musicStops++;
      musicOn = false;
      if (musicTimer !== null) {
        clearInterval(musicTimer);
        musicTimer = null;
      }
      applyMusicGain();
    };

    api.setMusicDuck = (level) => {
      musicDuck = Math.max(0, Math.min(1, level));
      applyMusicGain();
    };

    api.debug = () => ({
      hasCtx: !!actx,
      ctxState: actx ? actx.state : 'none',
      muted,
      engineReady,
      musicOn,
      musicStep,
      musicDuck,
      stats: Object.assign({}, stats)
    });

    return api;
  })();

  /* ========================================================================
     4. DOM 引用
     ======================================================================== */

  const $ = (id) => document.getElementById(id);
  const dom = {
    canvas: $('game'),
    overlay: $('overlay'),
    hitVignette: $('hitVignette'),
    levelTag: $('levelTag'),
    stageName: $('stageName'),
    enemyLeft: $('enemyLeft'),
    hpValue: $('hpValue'),
    hpFill: $('hpFill'),
    armorBar: $('armorBar'),
    reloadState: $('reloadState'),
    reloadFill: $('reloadFill'),
    reloadBar: $('reloadBar'),
    aimDir: $('aimDir'),
    aimDeg: $('aimDeg'),
    livesDots: $('livesDots'),
    crewState: $('crewState'),
    battleStage: $('battleStage'),
    scoreValue: $('scoreValue'),
    killValue: $('killValue'),
    levelPips: $('levelPips'),
    roster: $('roster'),
    statusChip: $('statusChip'),
    topStatus: $('topStatus'),
    soundBtn: $('soundBtn'),
    themeBtn: $('themeBtn'),
    themeLabel: $('themeLabel'),
    pauseBtn: $('pauseBtn'),
    clearDataBtn: $('clearDataBtn'),
    toast: $('toast'),
    difficultyChip: $('difficultyChip'),
    difficultyLabel: $('difficultyLabel'),
    turnStepSelect: $('turnStepSelect'),
    turnStepLabel: $('turnStepLabel')
  };
  const ctx = dom.canvas.getContext('2d');

  /* ========================================================================
     5. 预渲染贴图与地面
     ======================================================================== */

  const sprites = { brick: [[], []], steel: [], bush: [] };

  function makeSprite(w, h) {
    const cv = document.createElement('canvas');
    cv.width = w * GS;
    cv.height = h * GS;
    const g = cv.getContext('2d');
    g.scale(GS, GS);
    return { cv, g };
  }

  function buildBrick(variant, damaged) {
    const S = TILE;
    const { cv, g } = makeSprite(S, S);
    g.fillStyle = '#382e27';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 46; i++) {
      g.fillStyle = i % 2 ? 'rgba(96,82,68,0.32)' : 'rgba(20,15,11,0.36)';
      g.fillRect(Math.random() * S, Math.random() * S, 1.3, 1.3);
    }
    const pal = ['#9a5438', '#8d4a33', '#a25e40', '#854531', '#97523a'];
    for (let r = 0; r < 4; r++) {
      const y = r * 10 + 0.9;
      const h = 8.2;
      const start = r % 2 === 0 ? 0 : -10;
      for (let k = 0; k < 4; k++) {
        const bx = start + k * 20 + 0.9 + ((variant * 3 + r * 2 + k) % 3 - 1) * 0.25;
        const x0 = Math.max(0.4, bx);
        const x1 = Math.min(S - 0.4, bx + 18.2);
        if (x1 - x0 < 4) continue;
        const idx = mod(k * 2 + r * 3 + variant * 5 + (start < 0 ? 1 : 0), pal.length);
        g.fillStyle = pal[idx];
        g.fillRect(x0, y, x1 - x0, h);
        g.fillStyle = 'rgba(255,214,172,0.24)';
        g.fillRect(x0, y, x1 - x0, 1.1);
        g.fillStyle = 'rgba(255,210,165,0.10)';
        g.fillRect(x0, y, 1.1, h);
        g.fillStyle = 'rgba(28,14,8,0.36)';
        g.fillRect(x0, y + h - 1.5, x1 - x0, 1.5);
        g.fillStyle = 'rgba(28,14,8,0.25)';
        g.fillRect(x1 - 1.1, y, 1.1, h);
        const seed = k * 7 + r * 11 + variant * 13 + (start < 0 ? 3 : 0);
        if (seed % 3 === 0) {
          g.fillStyle = 'rgba(36,18,10,0.26)';
          g.fillRect(x0 + 3 + (seed % 5), y + 3 + (seed % 3), 2.6, 1.1);
        }
        if (seed % 4 === 0) {
          g.fillStyle = 'rgba(255,220,180,0.14)';
          g.fillRect(x0 + 9, y + 5, 4, 1);
        }
        if (seed % 5 === 0) {
          g.fillStyle = 'rgba(36,18,10,0.22)';
          g.beginPath();
          g.ellipse(x0 + 13, y + 2.6, 1.2, 0.8, 0, 0, TAU);
          g.fill();
        }
      }
    }
    if (damaged) {
      g.strokeStyle = 'rgba(18,12,9,0.85)';
      g.lineWidth = 1.25;
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(6, 3); g.lineTo(11, 10); g.lineTo(8, 17); g.lineTo(15, 24); g.lineTo(12, 34);
      g.moveTo(11, 10); g.lineTo(20, 12); g.lineTo(25, 8);
      g.moveTo(29, 38); g.lineTo(32, 29); g.lineTo(27, 22); g.lineTo(31, 16);
      g.stroke();
      g.fillStyle = '#231b16';
      g.beginPath(); g.ellipse(30, 11, 5.5, 4, 0.35, 0, TAU); g.fill();
      g.beginPath(); g.ellipse(10, 31, 4.2, 3.2, -0.2, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,214,172,0.28)';
      g.fillRect(25, 7.6, 6, 1.2);
      g.fillStyle = 'rgba(38,33,28,0.22)';
      g.fillRect(0, 0, S, S);
      g.fillStyle = '#a25a3d';
      g.fillRect(21, 25, 3.5, 2);
      g.fillRect(34, 20, 2.5, 2.4);
      g.fillRect(4, 12, 2.5, 2);
    }
    g.strokeStyle = 'rgba(18,13,10,0.55)';
    g.lineWidth = 1;
    g.strokeRect(0.5, 0.5, S - 1, S - 1);
    return cv;
  }

  function buildSteel(variant) {
    const S = TILE;
    const { cv, g } = makeSprite(S, S);
    g.fillStyle = '#14181b';
    g.fillRect(0, 0, S, S);

    let grd = g.createLinearGradient(0, 0, S, S);
    grd.addColorStop(0, '#8b969a');
    grd.addColorStop(0.3, '#5e696e');
    grd.addColorStop(0.65, '#4b5459');
    grd.addColorStop(1, '#2f363a');
    g.fillStyle = grd;
    roundRect(g, 1.6, 1.6, S - 3.2, S - 3.2, 2.6);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.24)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(3, 34); g.lineTo(3, 4); g.lineTo(34, 4);
    g.stroke();
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 1.4;
    roundRect(g, 1.6, 1.6, S - 3.2, S - 3.2, 2.6);
    g.stroke();

    grd = g.createLinearGradient(8, 8, 32, 32);
    grd.addColorStop(0, '#4e585d');
    grd.addColorStop(0.5, '#3e474c');
    grd.addColorStop(1, '#2c3337');
    g.fillStyle = grd;
    roundRect(g, 8, 8, 24, 24, 1.6);
    g.fill();
    g.strokeStyle = 'rgba(0,0,0,0.5)';
    g.lineWidth = 1;
    roundRect(g, 8, 8, 24, 24, 1.6);
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.lineWidth = 0.8;
    g.beginPath();
    g.moveTo(9.5, 30); g.lineTo(9.5, 9.5); g.lineTo(30, 9.5);
    g.stroke();

    g.lineCap = 'round';
    const braces = [[10.5, 10.5, 29.5, 29.5], [29.5, 10.5, 10.5, 29.5]];
    for (const b of braces) {
      g.strokeStyle = 'rgba(14,18,21,0.65)';
      g.lineWidth = 3.4;
      g.beginPath(); g.moveTo(b[0], b[1]); g.lineTo(b[2], b[3]); g.stroke();
      g.strokeStyle = 'rgba(150,165,170,0.28)';
      g.lineWidth = 1.1;
      g.beginPath(); g.moveTo(b[0] - 0.6, b[1] - 0.6); g.lineTo(b[2] - 0.6, b[3] - 0.6); g.stroke();
    }

    g.fillStyle = '#2a3034';
    g.beginPath(); g.arc(20, 20, 4.6, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(170,185,190,0.35)';
    g.lineWidth = 1;
    g.beginPath(); g.arc(20, 20, 4.6, 0, TAU); g.stroke();
    g.fillStyle = '#13171a';
    g.beginPath(); g.arc(20, 20, 1.7, 0, TAU); g.fill();

    const rivets = [[5.2, 5.2], [34.8, 5.2], [5.2, 34.8], [34.8, 34.8], [20, 4.9], [4.9, 20], [35.1, 20], [20, 35.1]];
    for (const rv of rivets) {
      const rx = rv[0], ry = rv[1];
      g.fillStyle = 'rgba(8,10,12,0.65)';
      g.beginPath(); g.arc(rx + 0.5, ry + 0.6, 2.05, 0, TAU); g.fill();
      const rg = g.createRadialGradient(rx - 0.6, ry - 0.7, 0.2, rx, ry, 2.1);
      rg.addColorStop(0, '#b9c3c6');
      rg.addColorStop(0.55, '#6d787d');
      rg.addColorStop(1, '#262c30');
      g.fillStyle = rg;
      g.beginPath(); g.arc(rx, ry, 1.8, 0, TAU); g.fill();
    }

    g.strokeStyle = 'rgba(235,240,240,0.16)';
    g.lineWidth = 0.8;
    if (variant === 0) {
      g.beginPath(); g.moveTo(12, 31); g.lineTo(19, 26); g.stroke();
      g.beginPath(); g.moveTo(25, 6); g.lineTo(28, 9); g.stroke();
    } else if (variant === 1) {
      g.beginPath(); g.moveTo(11, 15); g.lineTo(16, 12); g.stroke();
      g.beginPath(); g.moveTo(31, 26); g.lineTo(35, 22); g.stroke();
    } else {
      g.beginPath(); g.moveTo(14, 30); g.lineTo(22, 33); g.stroke();
      g.fillStyle = 'rgba(202,150,72,0.34)';
      g.beginPath(); g.arc(6, 34, 1.4, 0, TAU); g.fill();
    }
    g.fillStyle = 'rgba(120,70,40,0.25)';
    g.fillRect(12, 33, 3, 1);
    g.fillRect(33, 13, 1.5, 2.5);
    return cv;
  }

  function buildBush(variant) {
    const S = 48;
    const { cv, g } = makeSprite(S, S);
    const rng = mulberry32(9001 + variant * 137);
    g.fillStyle = 'rgba(12,14,8,0.4)';
    g.beginPath(); g.ellipse(25, 26, 20, 18, 0, 0, TAU); g.fill();

    const layers = [
      { n: 18, rmin: 5, rmax: 8.5, pal: ['#1f2c17', '#26361c', '#2d3f21', '#334727'], dist: 14, leaf: 1.0, alpha: 0.96 },
      { n: 24, rmin: 3.2, rmax: 5.8, pal: ['#3a4f29', '#435b2e', '#4d6634', '#57723a'], dist: 15, leaf: 0.9, alpha: 0.96 },
      { n: 22, rmin: 2.2, rmax: 4.2, pal: ['#5e793f', '#6a8646', '#77944e', '#86a25a'], dist: 14, leaf: 0.8, alpha: 0.95 },
      { n: 14, rmin: 1.2, rmax: 2.4, pal: ['#98b066', '#a9bf76', '#b9c984'], dist: 12, leaf: 0.7, alpha: 0.9 }
    ];
    for (const L of layers) {
      for (let i = 0; i < L.n; i++) {
        const ang = rng() * TAU;
        const rr = Math.sqrt(rng()) * L.dist;
        const x = 24 + Math.cos(ang) * rr + (L.leaf < 1 ? -rr * 0.06 : 0);
        const y = 24 + Math.sin(ang) * rr * 0.92 - (L.leaf < 1 ? rr * 0.05 : 0);
        const rx = lerp(L.rmin, L.rmax, rng()) * L.leaf;
        const ry = rx * (0.55 + rng() * 0.3);
        const col = L.pal[Math.floor(rng() * L.pal.length)];
        if (L.leaf < 1) {
          g.fillStyle = 'rgba(10,16,8,0.28)';
          g.beginPath(); g.ellipse(x + 1.1, y + 1.3, rx, ry, ang, 0, TAU); g.fill();
        }
        g.globalAlpha = L.alpha;
        g.fillStyle = col;
        g.beginPath(); g.ellipse(x, y, rx, ry, ang, 0, TAU); g.fill();
        g.globalAlpha = 1;
        if (L.leaf < 1 && rng() < 0.5) {
          g.strokeStyle = 'rgba(20,32,14,0.32)';
          g.lineWidth = 0.7;
          g.beginPath();
          g.moveTo(x - Math.cos(ang) * rx * 0.7, y - Math.sin(ang) * rx * 0.7);
          g.lineTo(x + Math.cos(ang) * rx * 0.7, y + Math.sin(ang) * rx * 0.7);
          g.stroke();
        }
      }
    }
    // 叶隙：真正的透明孔洞，可隐约看到其下的坦克与地面
    g.globalCompositeOperation = 'destination-out';
    const gaps = [[15, 17, 4.6, 2.6], [31, 26, 5, 3], [22, 33, 4, 2.3], [33, 15, 3.4, 2.1], [18, 27, 2.8, 1.8]];
    for (const gp of gaps) {
      g.fillStyle = 'rgba(0,0,0,0.62)';
      g.beginPath(); g.ellipse(gp[0], gp[1], gp[2], gp[3], 0.4, 0, TAU); g.fill();
    }
    g.globalCompositeOperation = 'source-over';

    g.strokeStyle = 'rgba(70,58,38,0.55)';
    g.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      const a = rng() * TAU;
      const rr = 8 + rng() * 10;
      const x1 = 24 + Math.cos(a) * rr;
      const y1 = 24 + Math.sin(a) * rr;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x1 + Math.cos(a + 0.7) * 4, y1 + Math.sin(a + 0.7) * 4); g.stroke();
    }
    return cv;
  }

  function initSprites() {
    for (let v = 0; v < 3; v++) {
      sprites.brick[0][v] = buildBrick(v, false);
      sprites.brick[1][v] = buildBrick(v, true);
      sprites.steel[v] = buildSteel(v);
      sprites.bush[v] = buildBush(v);
    }
  }

  function buildGround(seed) {
    const W = WORLD_W, H = WORLD_H;
    const cv = document.createElement('canvas');
    cv.width = W * GS;
    cv.height = H * GS;
    const g = cv.getContext('2d');
    g.setTransform(GS, 0, 0, GS, 0, 0);
    const rng = mulberry32(seed);

    // 1. 底色
    let grd = g.createLinearGradient(0, 0, W, H);
    grd.addColorStop(0, '#978d68');
    grd.addColorStop(0.45, '#8c8360');
    grd.addColorStop(1, '#7f7758');
    g.fillStyle = grd;
    g.fillRect(0, 0, W, H);

    // 2. 大块深浅色斑
    const cols = ['rgba(108,116,82,0.34)', 'rgba(174,157,116,0.28)', 'rgba(93,86,63,0.30)', 'rgba(126,130,92,0.28)', 'rgba(67,72,52,0.22)', 'rgba(150,140,102,0.25)'];
    for (let i = 0; i < 95; i++) {
      const x = rng() * W, y = rng() * H;
      const rx = 30 + rng() * 95, ry = 18 + rng() * 55;
      g.save();
      g.translate(x, y);
      g.rotate(rng() * Math.PI);
      g.fillStyle = cols[Math.floor(rng() * cols.length)];
      g.beginPath();
      g.ellipse(0, 0, rx, ry, 0, 0, TAU);
      g.fill();
      g.restore();
    }

    // 3. 车辙土路
    g.lineCap = 'round';
    g.lineJoin = 'round';
    function track(y0, amp, phase, width, aOuter, aInner) {
      function trace(off) {
        g.beginPath();
        for (let x = -20; x <= W + 20; x += 30) {
          const y = y0 + off + Math.sin(x * 0.007 + phase) * amp + Math.sin(x * 0.019 + phase * 2.2) * amp * 0.35;
          if (x === -20) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
      }
      trace(0);
      g.strokeStyle = 'rgba(176,160,122,' + aOuter + ')';
      g.lineWidth = width;
      g.stroke();
      g.strokeStyle = 'rgba(108,97,72,' + aInner + ')';
      g.lineWidth = width * 0.38;
      g.stroke();
      for (const off of [-width * 0.17, width * 0.17]) {
        trace(off);
        g.strokeStyle = 'rgba(62,53,37,0.16)';
        g.lineWidth = 3.2;
        g.stroke();
      }
    }
    track(118, 14, 0.6, 86, 0.12, 0.08);
    track(465, 18, 2.3, 78, 0.10, 0.08);

    g.save();
    g.translate(175, 0);
    g.strokeStyle = 'rgba(170,155,118,0.07)';
    g.lineWidth = 58;
    g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(14, 140, -18, 320, 8, 610); g.stroke();
    g.strokeStyle = 'rgba(95,85,62,0.07)';
    g.lineWidth = 20;
    g.stroke();
    g.restore();
    g.save();
    g.translate(770, 0);
    g.strokeStyle = 'rgba(170,155,118,0.06)';
    g.lineWidth = 52;
    g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(-12, 180, 16, 360, -6, 610); g.stroke();
    g.restore();

    // 4. 干裂纹
    for (let i = 0; i < 10; i++) {
      let x = rng() * W, y = rng() * H;
      let a = rng() * TAU;
      g.beginPath();
      g.moveTo(x, y);
      const n = 3 + Math.floor(rng() * 4);
      for (let k = 0; k < n; k++) {
        a += (rng() - 0.5) * 1.4;
        const len = 8 + rng() * 26;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        g.lineTo(x, y);
      }
      g.strokeStyle = 'rgba(48,40,28,' + (0.14 + rng() * 0.12) + ')';
      g.lineWidth = 0.8 + rng() * 0.7;
      g.stroke();
    }

    // 5. 弹坑
    for (let i = 0; i < 7; i++) {
      const x = 50 + rng() * (W - 100), y = 50 + rng() * (H - 100);
      const r = 12 + rng() * 16;
      const cg = g.createRadialGradient(x - r * 0.2, y - r * 0.2, 1, x, y, r * 1.25);
      cg.addColorStop(0, 'rgba(38,31,22,0.62)');
      cg.addColorStop(0.55, 'rgba(58,48,34,0.42)');
      cg.addColorStop(1, 'rgba(70,60,44,0)');
      g.fillStyle = cg;
      g.beginPath();
      g.ellipse(x, y, r * 1.25, r, rng() * 0.6, 0, TAU);
      g.fill();
      g.strokeStyle = 'rgba(206,188,148,0.3)';
      g.lineWidth = 1.6;
      g.beginPath();
      g.ellipse(x - 1, y - 1, r * 0.95, r * 0.82, rng() * 0.5, Math.PI * 0.95, Math.PI * 1.75);
      g.stroke();
      for (let k = 0; k < 5; k++) {
        const a = rng() * TAU;
        g.strokeStyle = 'rgba(42,34,24,0.28)';
        g.lineWidth = 1;
        g.beginPath();
        g.moveTo(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5);
        g.lineTo(x + Math.cos(a) * r * (1.15 + rng() * 0.5), y + Math.sin(a) * r * (1.15 + rng() * 0.5));
        g.stroke();
      }
    }

    // 6. 细颗粒
    for (let i = 0; i < 9000; i++) {
      const x = rng() * W, y = rng() * H;
      const s = rng() < 0.82 ? 1 : 1.8;
      const light = rng() < 0.5;
      g.fillStyle = light
        ? 'rgba(232,214,172,' + (0.05 + rng() * 0.13) + ')'
        : 'rgba(46,38,26,' + (0.05 + rng() * 0.14) + ')';
      g.fillRect(x, y, s, s);
    }

    // 7. 碎石
    for (let i = 0; i < 170; i++) {
      const x = rng() * W, y = rng() * H;
      const rx = 1.2 + rng() * 2.6, ry = rx * (0.55 + rng() * 0.4);
      g.fillStyle = 'rgba(38,32,22,0.34)';
      g.beginPath(); g.ellipse(x + 1, y + 1.2, rx, ry, 0, 0, TAU); g.fill();
      g.fillStyle = rng() < 0.5 ? '#b4a88a' : '#8c826a';
      g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fill();
      g.fillStyle = 'rgba(255,248,225,0.25)';
      g.beginPath(); g.ellipse(x - rx * 0.25, y - ry * 0.25, rx * 0.45, ry * 0.4, 0, 0, TAU); g.fill();
    }

    // 8. 草丛
    const grass = ['rgba(66,82,44,0.62)', 'rgba(92,105,58,0.58)', 'rgba(120,121,76,0.5)', 'rgba(53,66,38,0.58)', 'rgba(142,133,86,0.45)'];
    for (let i = 0; i < 520; i++) {
      const x = rng() * W, y = rng() * H;
      const blades = 3 + Math.floor(rng() * 3);
      g.strokeStyle = grass[Math.floor(rng() * grass.length)];
      g.lineCap = 'round';
      for (let b = 0; b < blades; b++) {
        g.lineWidth = 0.9 + rng() * 0.6;
        const a = -Math.PI / 2 + (b - (blades - 1) / 2) * 0.45 + (rng() - 0.5) * 0.25;
        const len = 3 + rng() * 4.5;
        g.beginPath();
        g.moveTo(x + (rng() - 0.5) * 2, y + (rng() - 0.5) * 2);
        g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        g.stroke();
      }
    }

    // 9. 干草秆
    for (let i = 0; i < 80; i++) {
      const x = rng() * W, y = rng() * H;
      g.strokeStyle = 'rgba(190,170,120,0.2)';
      g.lineWidth = 0.9;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + 3 + rng() * 6, y + (rng() - 0.5) * 3);
      g.stroke();
    }

    // 10. 边缘压暗
    let eg = g.createLinearGradient(0, 0, 0, 46);
    eg.addColorStop(0, 'rgba(20,17,11,0.35)'); eg.addColorStop(1, 'rgba(20,17,11,0)');
    g.fillStyle = eg; g.fillRect(0, 0, W, 46);
    eg = g.createLinearGradient(0, H - 46, 0, H);
    eg.addColorStop(0, 'rgba(20,17,11,0)'); eg.addColorStop(1, 'rgba(20,17,11,0.32)');
    g.fillStyle = eg; g.fillRect(0, H - 46, W, 46);
    eg = g.createLinearGradient(0, 0, 46, 0);
    eg.addColorStop(0, 'rgba(20,17,11,0.30)'); eg.addColorStop(1, 'rgba(20,17,11,0)');
    g.fillStyle = eg; g.fillRect(0, 0, 46, H);
    eg = g.createLinearGradient(W - 46, 0, W, 0);
    eg.addColorStop(0, 'rgba(20,17,11,0)'); eg.addColorStop(1, 'rgba(20,17,11,0.30)');
    g.fillStyle = eg; g.fillRect(W - 46, 0, 46, H);

    // 11. 大暗角
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.34, W / 2, H / 2, H * 0.86);
    vg.addColorStop(0, 'rgba(18,15,10,0)');
    vg.addColorStop(1, 'rgba(18,15,10,0.36)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);

    return cv;
  }

  /* ========================================================================
     6. 游戏状态
     ======================================================================== */

  let state = 'menu'; // menu | playing | paused | stageclear | victory | gameover
  let levelIndex = 0;
  let level = null;
  let grid = [];
  let groundCanvas = null;
  let groundCtx = null;

  let player = null;
  let enemies = [];
  let bullets = [];
  let particles = [];
  let tileFlashes = [];

  let spawnQueue = [];
  let spawnTimer = 0;
  let activeSpawnIndex = 0;

  let score = 0;
  let lives = 3;
  let campaignKills = 0;
  let levelKills = 0;
  let levelTotal = 0;
  let killByType = { scout: 0, medium: 0, heavy: 0 };
  let typeTotals = { scout: 0, medium: 0, heavy: 0 };
  let lastBonus = 0;

  const navDist = {
    scout: new Int16Array(NAV_COLS * NAV_ROWS),
    medium: new Int16Array(NAV_COLS * NAV_ROWS),
    heavy: new Int16Array(NAV_COLS * NAV_ROWS)
  };
  const navQueue = new Int32Array(NAV_COLS * NAV_ROWS);
  let flowTimer = 0;

  let shake = 0;
  let pendingGameOver = 0;
  let animTime = 0;
  let playTime = 0;

  let difficulty = 'normal';
  let turnStepDeg = TURN_STEP_DEFAULT;
  let enemyCountOverride = null; // null = 按难度自动；1–30 = 手工设置每关敌军数量
  let resetDiffOnMenu = false;
  let toastTimer = 0;
  let overlayAction = null;
  const THEME_KEY = 'tk-theme';
  let currentTheme = 'dark'; // dark = 夜间模式 | light = 白天模式
  let fireLocked = false;
  let debugHoldSpawns = false;
  let lastLivesSig = '';
  let lastPipSig = '';
  let playerStart = { x: 480, y: 562 };

  const keys = new Set();
  const keyVisuals = {};
  const DIRS4 = [[0, 1], [1, 0], [-1, 0], [0, -1]];

  function diffCfg() {
    return DIFFICULTIES[difficulty] || DIFFICULTIES.normal;
  }

  /* ========================================================================
     7. 地图 / 碰撞 / 寻路
     ======================================================================== */

  function tileAtPx(x, y) {
    const c = Math.floor(x / TILE);
    const r = Math.floor(y / TILE);
    if (c < 0 || r < 0 || c >= COLS || r >= ROWS) return null;
    return grid[r][c];
  }

  function isSolidTile(t) {
    return !!t && (t.type === 'brick' || t.type === 'steel' || t.type === 'water');
  }

  function collidesAt(x, y, r) {
    if (x - r < 0 || y - r < 0 || x + r > WORLD_W || y + r > WORLD_H) return true;
    const c0 = Math.floor((x - r) / TILE);
    const c1 = Math.floor((x + r) / TILE);
    const r0 = Math.floor((y - r) / TILE);
    const r1 = Math.floor((y + r) / TILE);
    for (let rr = r0; rr <= r1; rr++) {
      for (let cc = c0; cc <= c1; cc++) {
        const t = grid[rr] && grid[rr][cc];
        if (!isSolidTile(t)) continue;
        const nx = clamp(x, cc * TILE, (cc + 1) * TILE);
        const ny = clamp(y, rr * TILE, (rr + 1) * TILE);
        const dx = x - nx;
        const dy = y - ny;
        if (dx * dx + dy * dy < r * r - 0.01) return true;
      }
    }
    return false;
  }

  function moveTank(tank, dx, dy) {
    const r = tank.radius;
    const ox = tank.x, oy = tank.y;
    if (dx !== 0 && !collidesAt(tank.x + dx, tank.y, r)) tank.x += dx;
    if (dy !== 0 && !collidesAt(tank.x, tank.y + dy, r)) tank.y += dy;
    return tank.x !== ox || tank.y !== oy;
  }

  // 目标位置是否与其它坦克重叠（车体按圆形碰撞，半径覆盖履带外沿）
  function tankOverlapAt(self, x, y, gap) {
    const g = gap || 0;
    if (player && player.alive && player !== self) {
      const rr = self.radius + player.radius + g;
      const dx = player.x - x, dy = player.y - y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e.alive || e === self) continue;
      const rr = self.radius + e.radius + g;
      const dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy < rr * rr) return true;
    }
    return false;
  }

  // 预判前方路径点是否被其它坦克占住（用于寻路时提前换道避让）
  function tankBlockingPoint(self, x, y) {
    return tankOverlapAt(self, x, y, 4);
  }

  // 带车体互撞的移动：既不能穿墙，也不能与另一辆坦克重叠；分轴尝试以保留贴边滑动
  function moveTankFree(tank, dx, dy) {
    const r = tank.radius;
    let movedX = false, movedY = false, blockedByTank = false;
    function tryStep(nx, ny) {
      if (collidesAt(nx, ny, r)) return false;
      if (tankOverlapAt(tank, nx, ny, 0.5)) {
        blockedByTank = true;
        return false;
      }
      tank.x = nx;
      tank.y = ny;
      return true;
    }
    if (dx !== 0) movedX = tryStep(tank.x + dx, tank.y);
    if (dy !== 0) movedY = tryStep(tank.x, tank.y + dy);
    return { moved: movedX || movedY, blockedByTank: blockedByTank };
  }

  function lineOfSight(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const d = Math.hypot(dx, dy);
    const steps = Math.ceil(d / 8);
    for (let i = 1; i < steps; i++) {
      const k = i / steps;
      const t = tileAtPx(x0 + dx * k, y0 + dy * k);
      if (t && (t.type === 'brick' || t.type === 'steel' || t.type === 'bush')) return false;
    }
    return true;
  }

  // 为三种尺寸的坦克分别计算到玩家的导航距离场（半格 BFS）
  function computeFlow() {
    const target = player && player.alive ? player : playerStart;
    const tx = target.x, ty = target.y;
    const tcx = clamp(Math.floor(tx / NAV), 0, NAV_COLS - 1);
    const tcy = clamp(Math.floor(ty / NAV), 0, NAV_ROWS - 1);
    const queue = navQueue;

    for (let ci = 0; ci < NAV_CLASS_ORDER.length; ci++) {
      const cls = NAV_CLASS_ORDER[ci];
      const R = NAV_RADII[cls];
      const distArr = navDist[cls];
      distArr.fill(-1);

      // 目标附近找一个可容纳该尺寸坦克的导航格
      let start = -1;
      for (let ring = 0; ring <= 7 && start < 0; ring++) {
        for (let dy = -ring; dy <= ring && start < 0; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
            const nx = tcx + dx, ny = tcy + dy;
            if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
            if (!collidesAt((nx + 0.5) * NAV, (ny + 0.5) * NAV, R)) {
              start = ny * NAV_COLS + nx;
              break;
            }
          }
        }
      }
      if (start < 0) continue;

      let head = 0, tail = 0;
      queue[tail++] = start;
      distArr[start] = 0;
      while (head < tail) {
        const cur = queue[head++];
        const cd = distArr[cur];
        const cx = cur % NAV_COLS;
        const cy = (cur / NAV_COLS) | 0;
        for (let k = 0; k < 4; k++) {
          const nx = cx + DIRS4[k][0], ny = cy + DIRS4[k][1];
          if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
          const ni = ny * NAV_COLS + nx;
          if (distArr[ni] !== -1) continue;
          if (collidesAt((nx + 0.5) * NAV, (ny + 0.5) * NAV, R)) continue;
          distArr[ni] = cd + 1;
          queue[tail++] = ni;
        }
      }
    }
  }

  function navClassOf(e) {
    return e.kind === 'heavy' ? 'heavy' : e.kind === 'scout' ? 'scout' : 'medium';
  }

  // 沿距离场返回下一步的移动方向
  function navDirectionFor(e) {
    const cls = navClassOf(e);
    const distArr = navDist[cls];
    const ecx = clamp(Math.floor(e.x / NAV), 0, NAV_COLS - 1);
    const ecy = clamp(Math.floor(e.y / NAV), 0, NAV_ROWS - 1);

    let node = -1;
    let bestNodeDist = Infinity;
    for (let ring = 0; ring <= 4 && node < 0; ring++) {
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const nx = ecx + dx, ny = ecy + dy;
          if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
          const ni = ny * NAV_COLS + nx;
          if (distArr[ni] < 0) continue;
          const dd = dist((nx + 0.5) * NAV, (ny + 0.5) * NAV, e.x, e.y);
          if (dd < bestNodeDist) {
            bestNodeDist = dd;
            node = ni;
          }
        }
      }
    }
    if (node < 0) return null;

    const curD = distArr[node];
    const tx = player && player.alive ? player.x : playerStart.x;
    const ty = player && player.alive ? player.y : playerStart.y;
    const bx = node % NAV_COLS;
    const by = (node / NAV_COLS) | 0;
    let goalX = (bx + 0.5) * NAV;
    let goalY = (by + 0.5) * NAV;

    if (curD > 0) {
      // 在下一步候选格中优先选择空闲且朝向目标的一格；若前路被其它坦克占住则提前换道
      let bestProj = -Infinity;
      let freeNode = -1;
      let fallbackProj = -Infinity;
      let fallbackNode = -1;
      for (let k = 0; k < 4; k++) {
        const nx = bx + DIRS4[k][0], ny = by + DIRS4[k][1];
        if (nx < 0 || ny < 0 || nx >= NAV_COLS || ny >= NAV_ROWS) continue;
        const ni = ny * NAV_COLS + nx;
        if (distArr[ni] !== curD - 1) continue;
        const cx = (nx + 0.5) * NAV, cy = (ny + 0.5) * NAV;
        const proj = (cx - e.x) * (tx - e.x) + (cy - e.y) * (ty - e.y);
        if (tankBlockingPoint(e, cx, cy)) {
          if (proj > fallbackProj) {
            fallbackProj = proj;
            fallbackNode = ni;
          }
        } else if (proj > bestProj) {
          bestProj = proj;
          freeNode = ni;
        }
      }
      const nextNode = freeNode >= 0 ? freeNode : fallbackNode;
      if (nextNode >= 0) {
        goalX = ((nextNode % NAV_COLS) + 0.5) * NAV;
        goalY = (((nextNode / NAV_COLS) | 0) + 0.5) * NAV;
      }
    }

    let vx = goalX - e.x, vy = goalY - e.y;
    const len = Math.hypot(vx, vy);
    if (len < 0.001) return null;
    if (curD === 0 && len < 12) return null;
    const gt = tileAtPx(goalX, goalY);
    return { x: vx / len, y: vy / len, bush: !!(gt && gt.type === 'bush') };
  }

  /* ========================================================================
     8. 粒子与特效
     ======================================================================== */

  function addParticle(p) {
    const q = Object.assign({
      type: 'smoke', x: 0, y: 0, vx: 0, vy: 0, life: 0.6, size: 5, color: '150,140,120',
      alpha: 0.5, grow: 0, drag: 0.93, rot: 0, vr: 0, text: '', lineWidth: 2, r0: 0, r1: 20
    }, p);
    q.maxLife = q.life;
    particles.push(q);
    if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    return q;
  }

  function addText(x, y, text, color) {
    addParticle({ type: 'text', x: clamp(x, 30, WORLD_W - 30), y: clamp(y, 24, WORLD_H - 20), vy: -34, life: 0.95, size: 15, text: text, color: color || '255,226,164', drag: 0.94 });
  }

  function addGlow(x, y, size, rgb, alpha, life) {
    addParticle({ type: 'glow', x: x, y: y, size: size, color: rgb, alpha: alpha, life: life, drag: 1 });
  }

  function addRing(x, y, r0, r1, rgb, alpha, life, lineWidth) {
    addParticle({ type: 'ring', x: x, y: y, r0: r0, r1: r1, color: rgb, alpha: alpha, life: life, lineWidth: lineWidth || 2, drag: 1 });
  }

  function addSmokeBurst(x, y, count, rgb, alpha, size, life) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU);
      const s = rand(10, 55);
      addParticle({
        type: 'smoke', x: x + rand(-6, 6), y: y + rand(-6, 6),
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - 6,
        life: rand(life * 0.65, life), size: rand(size * 0.6, size), grow: rand(8, 16),
        alpha: alpha, color: rgb, drag: 0.93
      });
    }
  }

  function spawnSparks(x, y, count, opts) {
    const o = opts || {};
    const baseAngle = o.angle;
    const spread = o.spread === undefined ? Math.PI : o.spread;
    for (let i = 0; i < count; i++) {
      const a = baseAngle !== undefined ? baseAngle + rand(-spread, spread) : rand(0, TAU);
      const sp = rand(o.min || 70, o.max || 260);
      addParticle({
        type: 'spark', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.16, 0.46), color: o.color || '255,205,120', lineWidth: rand(1.1, 2.4), drag: 0.9
      });
    }
  }

  function burstHit(x, y, isPlayer) {
    spawnSparks(x, y, isPlayer ? 14 : 12, { color: isPlayer ? '255,180,110' : '255,220,140', min: 80, max: 300 });
    addGlow(x, y, 26, '255,200,130', 0.85, 0.13);
    addRing(x, y, 5, 26, '255,215,160', 0.5, 0.22, 1.8);
    addSmokeBurst(x, y, 3, '62,56,48', 0.36, 6, 0.65);
    // 小碎片
    for (let i = 0; i < 4; i++) {
      const a = rand(0, TAU), sp = rand(70, 190);
      addParticle({ type: 'debris', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.4, 0.75), size: rand(1.6, 3), color: '70,66,58', drag: 0.93, vr: rand(-14, 14) });
    }
  }

  function spawnMuzzleFx(x, y, angle, kind) {
    const heavy = kind === 'heavy';
    const isP = kind === 'player';
    addGlow(x + Math.cos(angle) * 6, y + Math.sin(angle) * 6, (isP ? 23 : heavy ? 26 : 18), isP ? '255,205,125' : '255,170,105', 0.9, 0.085);
    spawnSparks(x, y, isP ? 5 : 3, { angle: angle, spread: 0.28, min: 240, max: 520, color: isP ? '255,235,180' : '255,200,140' });
  }

  function emitMuzzleSmoke(x, y, angle, scale) {
    const sc = scale || 1;
    for (let i = 0; i < 3; i++) {
      const a = angle + rand(-0.22, 0.22);
      const sp = rand(18, 58);
      addParticle({
        type: 'smoke', x: x + Math.cos(angle) * rand(2, 8), y: y + Math.sin(angle) * rand(2, 8),
        vx: Math.cos(a) * sp + rand(-8, 8), vy: Math.sin(a) * sp + rand(-8, 8) - 4,
        life: rand(0.45, 0.85), size: rand(3.2, 6) * sc, grow: rand(10, 16),
        alpha: 0.3, color: '192,182,160', drag: 0.92
      });
    }
  }

  function emitDust(p) {
    const art = ART.player;
    const bx = p.x - Math.cos(p.hullAngle) * art.hullL * 0.45;
    const by = p.y - Math.sin(p.hullAngle) * art.hullL * 0.45;
    addParticle({
      type: 'smoke', x: bx + rand(-4, 4), y: by + rand(-4, 4),
      vx: -Math.cos(p.hullAngle) * rand(8, 24) + rand(-9, 9),
      vy: -Math.sin(p.hullAngle) * rand(8, 24) + rand(-9, 9) - 4,
      life: rand(0.4, 0.75), size: rand(2.4, 4.4), grow: 10, alpha: 0.24, color: '182,166,130', drag: 0.93
    });
  }

  function emitEnemyDust(e) {
    const art = ART[e.kind];
    const bx = e.x - Math.cos(e.hullAngle) * art.hullL * 0.42;
    const by = e.y - Math.sin(e.hullAngle) * art.hullL * 0.42;
    addParticle({
      type: 'smoke', x: bx + rand(-3, 3), y: by + rand(-3, 3),
      vx: -Math.cos(e.hullAngle) * rand(6, 18) + rand(-6, 6),
      vy: -Math.sin(e.hullAngle) * rand(6, 18) + rand(-6, 6) - 3,
      life: rand(0.35, 0.65), size: rand(2, 3.8), grow: 9, alpha: 0.2, color: '174,158,124', drag: 0.93
    });
  }

  function emitLeaf(x, y) {
    const col = pick(['86,112,56', '106,132,66', '72,94,48', '128,148,78']);
    const a = rand(0, TAU), sp = rand(14, 46);
    addParticle({
      type: 'leaf', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 12,
      life: rand(0.45, 0.85), size: rand(1.8, 3), color: col, alpha: 0.9, rot: rand(0, TAU), vr: rand(-7, 7), drag: 0.94
    });
  }

  function emitDamageSmoke(t) {
    const art = ART[t.kind];
    const bx = t.x - Math.cos(t.hullAngle) * art.hullL * 0.35;
    const by = t.y - Math.sin(t.hullAngle) * art.hullL * 0.35;
    addParticle({
      type: 'smoke', x: bx + rand(-3, 3), y: by + rand(-3, 3),
      vx: rand(-12, 12) - Math.cos(t.hullAngle) * 8, vy: rand(-12, 12) - Math.sin(t.hullAngle) * 8 - 10,
      life: rand(0.5, 0.95), size: rand(3, 5.5), grow: 12, alpha: 0.42,
      color: t.isPlayer ? '68,62,54' : '56,50,44', drag: 0.95
    });
  }

  function spawnBrickDebris(c, r, count, hitX, hitY) {
    const cx = hitX !== undefined ? hitX : (c + 0.5) * TILE;
    const cy = hitY !== undefined ? hitY : (r + 0.5) * TILE;
    const cols = ['150,82,56', '132,70,50', '168,94,64', '112,58,42', '90,72,58'];
    for (let i = 0; i < count; i++) {
      const a = rand(0, TAU), sp = rand(45, 220);
      addParticle({
        type: 'debris', x: cx + rand(-8, 8), y: cy + rand(-8, 8),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 20,
        life: rand(0.45, 0.95), size: rand(2.2, 5.5), color: pick(cols),
        drag: 0.92, rot: rand(0, TAU), vr: rand(-12, 12)
      });
    }
  }

  function explosion(x, y, scale) {
    const s = scale || 1;
    addGlow(x, y, 58 * s, '255,196,96', 0.95, 0.17);
    addGlow(x, y, 92 * s, '255,118,48', 0.5, 0.34);
    addRing(x, y, 8, 64 * s, '255,196,120', 0.6, 0.36, 3);
    addRing(x, y, 4, 38 * s, '255,235,200', 0.45, 0.22, 2);
    const sparkCols = ['255,224,140', '255,170,80', '255,120,56', '255,244,210'];
    const nSpark = Math.round(28 * s);
    for (let i = 0; i < nSpark; i++) {
      const a = rand(0, TAU), sp = rand(60, 380) * (0.7 + s * 0.3);
      addParticle({
        type: 'spark', x: x + rand(-6, 6), y: y + rand(-6, 6),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.25, 0.75), color: pick(sparkCols), lineWidth: rand(1.2, 2.8), drag: 0.92
      });
    }
    const smokeCols = ['50,46,41', '72,66,58', '94,86,76', '36,34,30'];
    const nSmoke = Math.round(14 * s);
    for (let i = 0; i < nSmoke; i++) {
      const a = rand(0, TAU), rr = rand(0, 16 * s), sp = rand(14, 92);
      addParticle({
        type: 'smoke', x: x + Math.cos(a) * rr, y: y + Math.sin(a) * rr,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 12,
        life: rand(0.8, 1.8), size: rand(5, 11) * s, grow: rand(8, 16),
        alpha: 0.5, color: pick(smokeCols), drag: 0.94
      });
    }
    const debrisCols = ['48,44,38', '92,82,68', '130,116,96', '70,62,52'];
    for (let i = 0; i < Math.round(9 * s); i++) {
      const a = rand(0, TAU), sp = rand(90, 300);
      addParticle({
        type: 'debris', x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rand(0.6, 1.15), size: rand(2.2, 5.4), color: pick(debrisCols),
        drag: 0.93, rot: rand(0, TAU), vr: rand(-16, 16)
      });
    }
  }

  function stampWreck(x, y, r) {
    const g = groundCtx;
    if (!g) return;
    g.save();
    const grad = g.createRadialGradient(x, y, 1, x, y, r * 1.7);
    grad.addColorStop(0, 'rgba(14,12,9,0.78)');
    grad.addColorStop(0.45, 'rgba(22,18,13,0.5)');
    grad.addColorStop(1, 'rgba(24,20,14,0)');
    g.fillStyle = grad;
    g.beginPath(); g.arc(x, y, r * 1.7, 0, TAU); g.fill();
    g.strokeStyle = 'rgba(18,14,10,0.42)';
    g.lineWidth = 1.2;
    for (let i = 0; i < 7; i++) {
      const a = rand(0, TAU), l = rand(r * 0.8, r * 2.1);
      g.beginPath();
      g.moveTo(x + Math.cos(a) * r * 0.4, y + Math.sin(a) * r * 0.4);
      g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    g.fillStyle = 'rgba(30,25,18,0.5)';
    for (let i = 0; i < 8; i++) {
      g.beginPath();
      g.arc(x + rand(-r * 1.5, r * 1.5), y + rand(-r * 1.5, r * 1.5), rand(1, 2.4), 0, TAU);
      g.fill();
    }
    g.restore();
  }

  function stampTracks(t) {
    const art = ART[t.kind];
    const g = groundCtx;
    if (!g) return;
    g.save();
    g.translate(t.x, t.y);
    g.rotate(t.hullAngle);
    const ty = art.hullW / 2 + art.treadW / 2 + 0.5;
    g.fillStyle = 'rgba(38,30,20,0.05)';
    g.fillRect(-art.treadL / 2, -ty - art.treadW / 2, art.treadL, art.treadW);
    g.fillRect(-art.treadL / 2, ty - art.treadW / 2, art.treadL, art.treadW);
    g.fillStyle = 'rgba(22,18,12,0.06)';
    for (let x = -art.treadL / 2 + 3; x < art.treadL / 2 - 2; x += 5.2) {
      g.fillRect(x, -ty - art.treadW / 2, 1.4, art.treadW);
      g.fillRect(x, ty - art.treadW / 2, 1.4, art.treadW);
    }
    g.restore();
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const dr = Math.pow(p.drag, dt * 60);
      p.vx *= dr;
      p.vy *= dr;
      p.rot += p.vr * dt;
      if (p.grow) p.size += p.grow * dt;
    }
    for (let i = tileFlashes.length - 1; i >= 0; i--) {
      tileFlashes[i].life -= dt;
      if (tileFlashes[i].life <= 0) tileFlashes.splice(i, 1);
    }
  }

  /* ========================================================================
     9. 玩家
     ======================================================================== */

  function createPlayer(invuln) {
    return {
      isPlayer: true,
      kind: 'player',
      x: playerStart.x,
      y: playerStart.y,
      radius: PLAYER_RADIUS,
      hp: 100,
      maxHp: 100,
      alive: true,
      hullAngle: -Math.PI / 2,
      moveAngle: null,
      turretAngle: -Math.PI / 2,
      aimTarget: -Math.PI / 2,
      reload: 0,
      reloadMax: diffCfg().playerReload,
      speed: PLAYER_SPEED,
      invuln: invuln === undefined ? 1.6 : invuln,
      flash: 0,
      recoil: 0,
      muzzleFlash: 0,
      treadPhase: 0,
      vx: 0,
      vy: 0,
      animMoving: false,
      trackAccum: 0,
      lastTrackX: 0,
      lastTrackY: 0,
      dustTimer: 0,
      smokeTimer: 0,
      respawnTimer: 0,
      hitCount: 0,
      seed: 1.7
    };
  }

  function updatePlayer(dt) {
    const p = player;
    if (!p) return;

    p.flash = Math.max(0, p.flash - dt);
    p.recoil = Math.max(0, p.recoil - dt * 7.5);
    p.muzzleFlash = Math.max(0, p.muzzleFlash - dt);

    if (!p.alive) {
      if (pendingGameOver > 0) {
        pendingGameOver -= dt;
        if (pendingGameOver <= 0) {
          pendingGameOver = 0;
          triggerGameOver();
        }
      } else if (p.respawnTimer > 0) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) respawnPlayer();
      }
      return;
    }

    p.invuln = Math.max(0, p.invuln - dt);

    // 装填
    const prevReload = p.reload;
    if (p.reload > 0) {
      p.reload = Math.max(0, p.reload - dt);
      if (prevReload > 0 && p.reload === 0) Sfx.reload();
    }

    // 车体移动（WASD）
    let mx = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
    let my = (keys.has('KeyS') ? 1 : 0) - (keys.has('KeyW') ? 1 : 0);
    const oldX = p.x, oldY = p.y;
    if (mx !== 0 || my !== 0) {
      const len = Math.hypot(mx, my);
      mx /= len; my /= len;
      p.moveAngle = Math.atan2(my, mx);
      const here = tileAtPx(p.x, p.y);
      const terr = here && here.type === 'bush' ? 0.62 : 1;
      const step = p.speed * terr * dt;
      const moved = moveTankFree(p, mx * step, my * step).moved;
      if (moved) {
        const actual = Math.hypot(p.x - oldX, p.y - oldY);
        p.treadPhase += actual * 0.45;
        p.animMoving = true;
        p.trackAccum += actual;
        if (p.trackAccum >= 9) {
          p.trackAccum = 0;
          stampTracks(p);
        }
        p.dustTimer -= dt;
        if (p.dustTimer <= 0) {
          p.dustTimer = 0.11;
          emitDust(p);
          if (here && here.type === 'bush' && Math.random() < 0.55) emitLeaf(p.x + rand(-14, 14), p.y + rand(-14, 14));
        }
      } else {
        p.animMoving = false;
      }
      p.hullAngle = approachAngle(p.hullAngle, p.moveAngle, 10.5 * dt);
    } else {
      p.moveAngle = null;
      p.animMoving = false;
    }

    const idt = dt > 0 ? 1 / dt : 60;
    p.vx = lerp(p.vx, (p.x - oldX) * idt, 0.25);
    p.vy = lerp(p.vy, (p.y - oldY) * idt, 0.25);

    // 炮口控制：方向键按所选步进角度旋转（默认 30°）；按住 Q / E 可连续微调，指向任意角度
    const fine = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
    if (fine !== 0) {
      p.aimTarget = normAngle(p.aimTarget + fine * FINE_TURN_SPEED * dt);
    }
    p.turretAngle = p.aimTarget;

    // 开火（按下或按住 Enter，装填完毕自动连发）
    if (keys.has('Enter') && !fireLocked && p.reload <= 0) {
      let mine = 0;
      for (let i = 0; i < bullets.length; i++) {
        if (bullets[i].owner === 'player' && !bullets[i].dead) mine++;
      }
      if (mine < MAX_PLAYER_SHELLS) firePlayer();
    }

    // 重伤冒烟
    if (p.hp < p.maxHp * 0.42) {
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = 0.16;
        emitDamageSmoke(p);
      }
    }
  }

  function firePlayer() {
    const p = player;
    if (!p || !p.alive) return;
    const art = ART.player;
    p.turretAngle = p.aimTarget;
    const a = p.aimTarget;
    const mx = Math.cos(a), my = Math.sin(a);
    const sx = p.x + mx * art.barrelLen;
    const sy = p.y + my * art.barrelLen;
    bullets.push({
      x: sx, y: sy, vx: mx * PLAYER_BULLET_SPEED, vy: my * PLAYER_BULLET_SPEED,
      owner: 'player', damage: PLAYER_DAMAGE, life: 2.4, radius: 3, dead: false
    });
    p.reload = p.reloadMax;
    p.recoil = 1;
    p.muzzleFlash = 0.07;
    shake = Math.max(shake, 2.4);
    Sfx.fire(true, 'player');
    spawnMuzzleFx(sx, sy, a, 'player');
    emitMuzzleSmoke(sx, sy, a, 1);
  }

  function respawnPlayer() {
    const p = player;
    p.alive = true;
    p.x = playerStart.x;
    p.y = playerStart.y;
    p.hp = p.maxHp;
    p.hullAngle = -Math.PI / 2;
    p.moveAngle = null;
    p.turretAngle = -Math.PI / 2;
    p.aimTarget = -Math.PI / 2;
    p.reload = 0;
    p.invuln = 2.8;
    p.flash = 0;
    p.recoil = 0;
    p.vx = 0;
    p.vy = 0;
    p.hitCount = 0;
    p.trackAccum = 0;
    addRing(p.x, p.y, 6, 52, '242,225,185', 0.65, 0.5, 2.2);
    addSmokeBurst(p.x, p.y, 8, '150,138,112', 0.38, 7, 0.7);
    addText(p.x, p.y - 42, '车组就位', '242,228,196');
    Sfx.spawn();
    flowTimer = 0;
  }

  function destroyPlayer() {
    const p = player;
    p.alive = false;
    p.vx = 0;
    p.vy = 0;
    p.animMoving = false;
    explosion(p.x, p.y, 1.32);
    stampWreck(p.x, p.y, 21);
    Sfx.explosion(true);
    shake = Math.max(shake, 10);
    lives = Math.max(0, lives - 1);
    addText(p.x, p.y - 40, lives > 0 ? '车组损失' : '坦克被毁', '255,160,110');
    if (lives > 0) {
      p.respawnTimer = 1.9;
    } else {
      p.respawnTimer = 0;
      pendingGameOver = 1.55;
    }
    flowTimer = 0;
    updateHUD();
  }

  /* ========================================================================
     10. 敌方坦克
     ======================================================================== */

  function spawnEnemy(kind, sp) {
    const base = ENEMY_SPECS[kind];
    const cfg = diffCfg();
    const s = Object.assign({}, base, {
      hp: Math.max(1, Math.round(base.hp * cfg.enemyHp)),
      speed: base.speed * cfg.enemySpeed,
      reload: base.reload * cfg.enemyReload,
      damage: Math.max(1, Math.round(base.damage * cfg.enemyDamage)),
      bulletSpeed: base.bulletSpeed * cfg.enemyBulletSpeed,
      jitter: base.jitter * cfg.enemyJitter,
      wobble: base.wobble * cfg.enemyWobble
    });
    const e = {
      isPlayer: false,
      kind: kind,
      spec: s,
      radius: s.radius,
      x: sp.x,
      y: sp.y,
      hp: s.hp,
      maxHp: s.hp,
      speed: s.speed,
      hullAngle: sp.angle,
      moveAngle: sp.angle,
      turretAngle: sp.angle,
      reload: rand(0.7, 1.35) * cfg.enemyReload,
      damage: s.damage,
      bulletSpeed: s.bulletSpeed,
      spawnT: 0.85,
      invuln: 0,
      flash: 0,
      recoil: 0,
      muzzleFlash: 0,
      treadPhase: 0,
      vx: 0,
      vy: 0,
      alive: true,
      seed: rand(0, 10),
      strafeDir: Math.random() < 0.5 ? -1 : 1,
      strafeTimer: rand(0.8, 1.8),
      blockedTimer: 0,
      followTimer: 0,
      smokeTimer: 0,
      dustTimer: 0,
      hitCount: 0,
      avoidX: 0,
      avoidY: 0,
      avoidTimer: 0,
      tankBlockTimer: 0,
      avoidSide: Math.random() < 0.5 ? -1 : 1
    };
    enemies.push(e);
    Sfx.spawn();
    addRing(sp.x, sp.y, 4, 46, '242,205,140', 0.55, 0.42, 2);
    addSmokeBurst(sp.x, sp.y, 8, '130,118,98', 0.4, 7, 0.7);
    return e;
  }

  function pickSpawnPoint() {
    const list = level.spawns;
    for (let attempt = 0; attempt < list.length; attempt++) {
      const idx = activeSpawnIndex % list.length;
      activeSpawnIndex++;
      const sp = list[idx];
      let ok = true;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (e.alive && dist(e.x, e.y, sp.x, sp.y) < 66) { ok = false; break; }
      }
      if (ok && player.alive && dist(player.x, player.y, sp.x, sp.y) < 104) ok = false;
      if (ok) return sp;
    }
    return null;
  }

  function updateSpawner(dt) {
    if (debugHoldSpawns || !spawnQueue.length) return;
    spawnTimer -= dt;
    if (spawnTimer > 0) return;
    const cfg = diffCfg();
    let active = 0;
    for (let i = 0; i < enemies.length; i++) if (enemies[i].alive) active++;
    if (active >= Math.max(2, level.maxActive + cfg.maxActiveDelta)) {
      spawnTimer = 0.35;
      return;
    }
    const sp = pickSpawnPoint();
    if (sp) {
      spawnEnemy(spawnQueue.shift(), sp);
      spawnTimer = level.spawnInterval * cfg.spawnInterval * rand(0.86, 1.14);
    } else {
      spawnTimer = 0.3;
    }
  }

  function enemyFire(e) {
    const s = e.spec;
    const art = ART[e.kind];
    const a = e.turretAngle + rand(-s.jitter, s.jitter);
    const mx = Math.cos(a), my = Math.sin(a);
    const sx = e.x + mx * art.barrelLen;
    const sy = e.y + my * art.barrelLen;
    bullets.push({
      x: sx, y: sy, vx: mx * s.bulletSpeed, vy: my * s.bulletSpeed,
      owner: 'enemy', damage: s.damage, life: 2.8, radius: 3, dead: false, kind: e.kind
    });
    e.reload = s.reload * rand(0.92, 1.14);
    e.recoil = 1;
    e.muzzleFlash = 0.07;
    Sfx.fire(false, e.kind);
    spawnMuzzleFx(sx, sy, a, e.kind);
    emitMuzzleSmoke(sx, sy, a, e.kind === 'heavy' ? 1.35 : 1);
  }

  function updateEnemy(e, dt) {
    e.flash = Math.max(0, e.flash - dt);
    e.recoil = Math.max(0, e.recoil - dt * 7.5);
    e.muzzleFlash = Math.max(0, e.muzzleFlash - dt);

    if (e.spawnT > 0) {
      e.spawnT -= dt;
      e.smokeTimer -= dt;
      if (e.smokeTimer <= 0 && e.spawnT > 0.08) {
        e.smokeTimer = 0.12;
        addParticle({
          type: 'smoke', x: e.x + rand(-14, 14), y: e.y + rand(-14, 14),
          vx: rand(-10, 10), vy: rand(-18, -4), life: rand(0.35, 0.6),
          size: rand(3, 5), grow: 12, alpha: 0.3, color: '150,136,112', drag: 0.94
        });
      }
      if (e.spawnT < 0) e.spawnT = 0;
      return;
    }

    const sp = e.spec;
    e.reload -= dt;

    const tgtAlive = player.alive;
    const tx = tgtAlive ? player.x : playerStart.x;
    const ty = tgtAlive ? player.y : playerStart.y;
    const dx = tx - e.x, dy = ty - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const los = tgtAlive && lineOfSight(e.x, e.y, tx, ty);

    let aim = null;
    let moveX = 0, moveY = 0;
    let wantSpeed = e.speed;
    let inCombat = false;
    let moved = false;

    e.strafeTimer -= dt;
    e.followTimer = Math.max(0, e.followTimer - dt);
    if (e.strafeTimer <= 0) {
      e.strafeTimer = rand(1.1, 2.3);
      if (Math.random() < 0.8) e.strafeDir = -e.strafeDir;
    }

    function followFlow() {
      const dir = navDirectionFor(e);
      if (!dir) return;
      moveX = dir.x; moveY = dir.y;
      wantSpeed = e.speed * (dir.bush ? 0.74 : 1);
    }

    if (los) {
      inCombat = true;
      const flight = d / e.bulletSpeed;
      const wob = Math.sin(playTime * 1.15 + e.seed * 2.1) * sp.wobble * Math.min(1, 160 / d + 0.35);
      const px = tx + player.vx * flight * sp.lead;
      const py = ty + player.vy * flight * sp.lead;
      aim = Math.atan2(py - e.y, px - e.x) + wob;
      if (d > sp.prefMax) {
        // 远距离接近时沿净空导航路径前进，避免直线追逐在窄口或墙角被卡住
        followFlow();
        if (moveX === 0 && moveY === 0) {
          moveX = dx / d; moveY = dy / d; wantSpeed = e.speed;
        }
      } else if (e.followTimer <= 0) {
        if (d < sp.prefMin) {
          moveX = -dx / d; moveY = -dy / d; wantSpeed = e.speed * 0.58;
        } else if (sp.strafe) {
          moveX = (-dy / d) * e.strafeDir;
          moveY = (dx / d) * e.strafeDir;
          wantSpeed = e.speed * 0.46;
        }
      } else {
        followFlow();
      }
    } else {
      followFlow();
      if (moveX !== 0 || moveY !== 0) aim = Math.atan2(moveY, moveX);
    }

    // 被其它坦克长时间挡住时，先侧移或后退让出通道，再回到导航路线，避免两车互相顶死
    if (e.avoidTimer > 0) {
      e.avoidTimer -= dt;
      moveX = e.avoidX;
      moveY = e.avoidY;
      wantSpeed = e.speed * 0.9;
      if (!inCombat) aim = Math.atan2(moveY, moveX);
    } else if (e.tankBlockTimer > 0.3 && (moveX !== 0 || moveY !== 0)) {
      const al = Math.hypot(moveX, moveY) || 1;
      const adx = moveX / al, ady = moveY / al;
      const probe = Math.max(34, e.radius * 1.6);
      const angles = [e.avoidSide * Math.PI * 0.5, -e.avoidSide * Math.PI * 0.5, Math.PI, e.avoidSide * Math.PI * 0.25, -e.avoidSide * Math.PI * 0.25];
      for (let ai = 0; ai < angles.length; ai++) {
        const ca = Math.cos(angles[ai]), sa = Math.sin(angles[ai]);
        const ax = adx * ca - ady * sa;
        const ay = adx * sa + ady * ca;
        let ok = true;
        for (let frac = 0.5; frac <= 1.001; frac += 0.5) {
          const px = e.x + ax * probe * frac, py = e.y + ay * probe * frac;
          if (collidesAt(px, py, e.radius) || tankOverlapAt(e, px, py, 2)) { ok = false; break; }
        }
        if (ok) {
          e.avoidX = ax;
          e.avoidY = ay;
          e.avoidTimer = 0.5;
          e.tankBlockTimer = 0;
          e.avoidSide = -e.avoidSide;
          break;
        }
      }
      if (e.avoidTimer > 0) {
        moveX = e.avoidX;
        moveY = e.avoidY;
        wantSpeed = e.speed * 0.9;
        if (!inCombat) aim = Math.atan2(moveY, moveX);
      }
    }

    // 行驶
    if (moveX !== 0 || moveY !== 0) {
      const l = Math.hypot(moveX, moveY) || 1;
      const ux = moveX / l, uy = moveY / l;
      const here = tileAtPx(e.x, e.y);
      const terr = here && here.type === 'bush' ? 0.72 : 1;
      const stepLen = wantSpeed * terr * dt;
      const bx = e.x, by = e.y;
      const mv = moveTankFree(e, ux * stepLen, uy * stepLen);
      const actual = Math.hypot(e.x - bx, e.y - by);
      e.moveAngle = Math.atan2(uy, ux);
      if (actual > stepLen * 0.3) {
        moved = true;
        e.treadPhase += actual * 0.42;
        e.blockedTimer = Math.max(0, e.blockedTimer - dt * 0.6);
        e.tankBlockTimer = 0;
        e.dustTimer -= dt;
        if (e.dustTimer <= 0 && inCombat) {
          e.dustTimer = 0.17;
          emitEnemyDust(e);
        }
      } else {
        e.blockedTimer += dt;
        if (mv.blockedByTank) e.tankBlockTimer += dt;
        else e.tankBlockTimer = 0;
        if (e.blockedTimer > 0.16) {
          e.blockedTimer = 0;
          if (inCombat) {
            e.followTimer = 0.85;
            e.strafeDir = -e.strafeDir;
          } else {
            flowTimer = Math.min(flowTimer, 0.04);
          }
        }
      }
    } else {
      e.blockedTimer = 0;
      e.tankBlockTimer = 0;
      e.moveAngle = null;
    }

    if (e.moveAngle !== null) {
      e.hullAngle = approachAngle(e.hullAngle, e.moveAngle, sp.turnRate * dt);
    }
    const targetAim = aim !== null ? aim : e.turretAngle;
    e.turretAngle = approachAngle(e.turretAngle, targetAim, sp.turretRate * dt);

    // 开火
    if (e.reload <= 0) {
      const aligned = Math.abs(angleDiff(e.turretAngle, targetAim)) < 0.075;
      if (los && aligned) enemyFire(e);
    }

    // 重伤冒烟
    if (e.hp < e.maxHp * 0.5) {
      e.smokeTimer -= dt;
      if (e.smokeTimer <= 0) {
        e.smokeTimer = 0.15 + Math.random() * 0.1;
        emitDamageSmoke(e);
      }
    }
  }

  // 安全分离：处理出生、复活或极端挤压造成的残余重叠，确保两车圆心距不小于半径和
  function separateTanks() {
    const tanks = [];
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].alive && enemies[i].spawnT <= 0) tanks.push(enemies[i]);
    }
    if (player && player.alive) tanks.push(player);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < tanks.length; i++) {
        for (let j = i + 1; j < tanks.length; j++) {
          const a = tanks[i], b = tanks[j];
          let dx = b.x - a.x, dy = b.y - a.y;
          let dd = Math.hypot(dx, dy);
          const minD = a.radius + b.radius + 0.5;
          if (dd >= minD) continue;
          if (dd < 0.001) { dx = rand(-1, 1); dy = rand(-1, 1); dd = Math.hypot(dx, dy) || 1; }
          const overlap = minD - dd;
          const nx = dx / dd, ny = dy / dd;
          const ma = a.kind === 'heavy' ? 1.7 : a.kind === 'scout' ? 0.8 : 1;
          const mb = b.kind === 'heavy' ? 1.7 : b.kind === 'scout' ? 0.8 : 1;
          const wa = mb / (ma + mb);
          const wb = ma / (ma + mb);
          moveTank(a, -nx * overlap * wa, -ny * overlap * wa);
          moveTank(b, nx * overlap * wb, ny * overlap * wb);
        }
      }
    }
  }

  /* ========================================================================
     11. 炮弹与伤害
     ======================================================================== */

  function hitTile(t, c, r, b) {
    const px = b.x, py = b.y;
    if (t.type === 'brick') {
      t.hp -= 1;
      tileFlashes.push({ c: c, r: r, life: 0.14, max: 0.14 });
      addSmokeBurst(px, py, 3, '136,116,94', 0.38, 5, 0.55);
      if (t.hp <= 0) {
        grid[r][c] = null;
        spawnBrickDebris(c, r, 14, px, py);
        spawnSparks(px, py, 4, { color: '255,205,150', min: 50, max: 160 });
        Sfx.brick(true);
        shake = Math.max(shake, 1.8);
        flowTimer = 0;
      } else {
        spawnBrickDebris(c, r, 6, px, py);
        Sfx.brick(false);
        shake = Math.max(shake, 1.1);
      }
    } else {
      tileFlashes.push({ c: c, r: r, life: 0.1, max: 0.1 });
      spawnSparks(px, py, 8, { color: '255,230,170', min: 80, max: 270 });
      addGlow(px, py, 17, '255,235,190', 0.8, 0.1);
      Sfx.steel();
    }
  }

  function damageEnemy(e, b) {
    if (!e.alive) return;
    if (e.spawnT > 0) {
      spawnSparks(b.x, b.y, 6, { color: '255,230,170', min: 60, max: 180 });
      addGlow(b.x, b.y, 15, '255,235,190', 0.7, 0.1);
      Sfx.steel();
      return;
    }
    e.hp -= b.damage;
    e.flash = 0.2;
    e.hitCount++;
    // 每一次命中装甲都播放金属撞击声（致命一击随后再叠加爆炸声）
    Sfx.hit(false);
    if (e.hp <= 0) {
      e.hp = 0;
      killEnemy(e);
    } else {
      burstHit(b.x, b.y, false);
      shake = Math.max(shake, 2.4);
      addText(e.x + rand(-8, 8), e.y - 27, '-' + b.damage, '255,224,150');
    }
  }

  function killEnemy(e) {
    if (!e.alive) return;
    e.alive = false;
    const heavy = e.kind === 'heavy';
    const medium = e.kind === 'medium';
    explosion(e.x, e.y, heavy ? 1.38 : medium ? 1.12 : 0.96);
    stampWreck(e.x, e.y, e.radius + 2);
    Sfx.explosion(heavy || medium);
    shake = Math.max(shake, heavy ? 8.5 : medium ? 6.2 : 5.2);
    levelKills++;
    campaignKills++;
    killByType[e.kind]++;
    const sc = Math.round(e.spec.score * diffCfg().scoreMult);
    score += sc;
    addText(e.x, e.y - 30, '+' + sc, '255,226,164');
    flowTimer = 0;
  }

  function damagePlayer(b) {
    const p = player;
    if (!p.alive) return;
    if (p.invuln > 0) {
      spawnSparks(b.x, b.y, 6, { color: '255,230,170', min: 60, max: 190 });
      addGlow(b.x, b.y, 16, '255,235,190', 0.7, 0.1);
      Sfx.steel();
      addText(p.x + rand(-8, 8), p.y - 30, '跳弹', '242,228,196');
      return;
    }
    p.hp -= b.damage;
    p.flash = 0.2;
    p.hitCount++;
    burstHit(b.x, b.y, true);
    shake = Math.max(shake, 5.6);
    flashVignette();
    Sfx.hit(true);
    addText(p.x + rand(-8, 8), p.y - 28, '-' + b.damage, '255,138,92');
    if (p.hp <= 0) {
      p.hp = 0;
      destroyPlayer();
    }
  }

  function updateBullets(dt) {
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (b.dead) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.dead = true;
        continue;
      }
      const speed = Math.hypot(b.vx, b.vy);
      const steps = Math.max(1, Math.ceil((speed * dt) / 6));
      const sdt = dt / steps;
      for (let s = 0; s < steps && !b.dead; s++) {
        b.x += b.vx * sdt;
        b.y += b.vy * sdt;
        if (b.x < 3 || b.x > WORLD_W - 3 || b.y < 3 || b.y > WORLD_H - 3) {
          b.dead = true;
          spawnSparks(clamp(b.x, 4, WORLD_W - 4), clamp(b.y, 4, WORLD_H - 4), 3, { color: '255,215,150', min: 40, max: 130 });
          break;
        }
        const c = Math.floor(b.x / TILE);
        const r = Math.floor(b.y / TILE);
        const t = r >= 0 && r < ROWS && c >= 0 && c < COLS ? grid[r][c] : null;
        if (t && (t.type === 'brick' || t.type === 'steel')) {
          b.dead = true;
          hitTile(t, c, r, b);
          break;
        }
        if (b.owner === 'player') {
          for (let k = 0; k < enemies.length; k++) {
            const e = enemies[k];
            if (!e.alive) continue;
            const rr = e.radius + b.radius;
            const ddx = e.x - b.x, ddy = e.y - b.y;
            if (ddx * ddx + ddy * ddy < rr * rr) {
              b.dead = true;
              damageEnemy(e, b);
              break;
            }
          }
        } else if (player.alive) {
          const rr = player.radius + b.radius;
          const ddx = player.x - b.x, ddy = player.y - b.y;
          if (ddx * ddx + ddy * ddy < rr * rr) {
            b.dead = true;
            damagePlayer(b);
          }
        }
      }
    }

    // 炮弹对撞：玩家炮弹可拦截敌方炮弹
    for (let i = 0; i < bullets.length; i++) {
      const pb = bullets[i];
      if (pb.dead || pb.owner !== 'player') continue;
      for (let j = 0; j < bullets.length; j++) {
        const eb = bullets[j];
        if (eb.dead || eb.owner !== 'enemy') continue;
        const dx = eb.x - pb.x, dy = eb.y - pb.y;
        if (dx * dx + dy * dy < 90) {
          pb.dead = true;
          eb.dead = true;
          const mx = (pb.x + eb.x) / 2, my = (pb.y + eb.y) / 2;
          spawnSparks(mx, my, 8, { color: '255,225,170', min: 60, max: 210 });
          addGlow(mx, my, 18, '255,220,160', 0.7, 0.12);
          Sfx.steel();
          break;
        }
      }
    }

    bullets = bullets.filter((b) => !b.dead);
  }

  /* ========================================================================
     12. 关卡流程
     ======================================================================== */

  function loadLevel(idx) {
    levelIndex = idx;
    level = LEVELS[idx];
    const variant = level.variants[difficulty] || level.variants.normal;
    const comp = currentCompFor(level);
    playerStart = { x: level.start.x, y: level.start.y };

    grid = [];
    for (let r = 0; r < ROWS; r++) {
      grid.push(new Array(COLS).fill(null));
      for (let c = 0; c < COLS; c++) {
        const ch = variant.map[r][c];
        if (ch === '#') grid[r][c] = { type: 'brick', hp: 2, variant: mod(r * 5 + c * 7, 3) };
        else if (ch === 'S') grid[r][c] = { type: 'steel', variant: mod(r * 2 + c * 3, 3) };
        else if (ch === 'W') grid[r][c] = { type: 'water' };
        else if (ch === 'B') grid[r][c] = { type: 'bush', variant: mod(r * 3 + c * 5, 3) };
      }
    }

    const seedShift = difficulty === 'easy' ? 0 : difficulty === 'hard' ? 97 : 43;
    groundCanvas = buildGround((level.seed || 4200 + idx * 173) + seedShift);
    groundCtx = groundCanvas.getContext('2d');
    groundCtx.setTransform(GS, 0, 0, GS, 0, 0);

    enemies = [];
    bullets = [];
    particles = [];
    tileFlashes = [];
    spawnQueue = comp.slice();
    spawnTimer = 0.85 * diffCfg().spawnInterval;
    activeSpawnIndex = 0;

    levelTotal = comp.length;
    levelKills = 0;
    killByType = { scout: 0, medium: 0, heavy: 0 };
    typeTotals = { scout: 0, medium: 0, heavy: 0 };
    for (let i = 0; i < comp.length; i++) typeTotals[comp[i]]++;
    lastBonus = 0;
    pendingGameOver = 0;
    debugHoldSpawns = false;
    shake = 0;
    playTime = 0;
    flowTimer = 0;

    player = createPlayer(1.6);
    computeFlow();

    dom.levelTag.textContent = '作战 ' + pad(idx + 1, 2);
    dom.stageName.textContent = level.name;
    buildRoster();
    lastLivesSig = '';
    lastPipSig = '';
    updateHUD();
  }

  function startGame() {
    Sfx.unlock();
    Sfx.startMusic();
    score = 0;
    lives = diffCfg().lives;
    campaignKills = 0;
    pendingGameOver = 0;
    loadLevel(0);
    state = 'playing';
    hideOverlay();
    clearKeys();
    Sfx.ui();
    updateHUD();
  }

  function nextLevel() {
    if (levelIndex + 1 >= LEVELS.length) return;
    loadLevel(levelIndex + 1);
    state = 'playing';
    hideOverlay();
    clearKeys();
    Sfx.startMusic();
    Sfx.ui();
    updateHUD();
  }

  function goMenu() {
    if (resetDiffOnMenu) {
      difficulty = 'normal';
      enemyCountOverride = null;
      resetDiffOnMenu = false;
    }
    score = 0;
    lives = diffCfg().lives;
    campaignKills = 0;
    pendingGameOver = 0;
    loadLevel(0);
    state = 'menu';
    clearKeys();
    Sfx.setEngine(0, false);
    Sfx.stopMusic();
    renderMenuOverlay();
    updateHUD();
  }

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    clearKeys();
    Sfx.setEngine(0, false);
    Sfx.setMusicDuck(0.55);
    Sfx.ui();
    showPauseOverlay();
    updateHUD();
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    hideOverlay();
    clearKeys();
    Sfx.setMusicDuck(1);
    Sfx.ui();
    updateHUD();
  }

  function stageClear() {
    lastBonus = Math.round((200 + levelIndex * 150 + lives * 60) * diffCfg().scoreMult);
    score += lastBonus;
    pendingGameOver = 0;
    clearKeys();
    Sfx.setEngine(0, false);
    if (levelIndex >= LEVELS.length - 1) {
      state = 'victory';
      Sfx.stopMusic();
      Sfx.victory();
      showVictoryOverlay();
    } else {
      state = 'stageclear';
      Sfx.setMusicDuck(0.45);
      Sfx.stageClear();
      showStageClearOverlay();
    }
    updateHUD();
  }

  function triggerGameOver() {
    state = 'gameover';
    clearKeys();
    Sfx.setEngine(0, false);
    Sfx.stopMusic();
    Sfx.defeat();
    showGameOverOverlay();
    updateHUD();
  }

  /* ========================================================================
     13. 主更新循环
     ======================================================================== */

  function decayShake(dt) {
    shake -= dt * 22;
    if (shake < 0.05) shake = 0;
  }

  function updateAmbient(dt) {
    updateParticles(dt);
    decayShake(dt);
  }

  function update(dt) {
    playTime += dt;

    flowTimer -= dt;
    if (flowTimer <= 0) {
      computeFlow();
      flowTimer = 0.22;
    }

    updateSpawner(dt);
    updatePlayer(dt);

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.alive) updateEnemy(e, dt);
    }

    separateTanks();
    updateBullets(dt);

    if (enemies.length) enemies = enemies.filter((e) => e.alive);
    updateParticles(dt);
    decayShake(dt);

    const moving = player && player.alive && player.animMoving;
    Sfx.setEngine(player && player.alive ? (moving ? 1 : 0.42) : 0, !!moving);

    if (state === 'playing' && !pendingGameOver && player.alive && spawnQueue.length === 0 && enemies.length === 0) {
      stageClear();
    }

    updateHUD();
  }

  /* ========================================================================
     14. 渲染：场景
     ======================================================================== */

  function waterPath(c, x, y, size, n, e, s, w) {
    const R = 13;
    const pad = 0.6;
    const x0 = x - (w ? pad : 0);
    const x1 = x + size + (e ? pad : 0);
    const y0 = y - (n ? pad : 0);
    const y1 = y + size + (s ? pad : 0);
    const tl = !n && !w ? R : 0;
    const tr = !n && !e ? R : 0;
    const br = !s && !e ? R : 0;
    const bl = !s && !w ? R : 0;
    c.beginPath();
    c.moveTo(x0 + tl, y0);
    c.lineTo(x1 - tr, y0);
    if (tr) c.quadraticCurveTo(x1, y0, x1, y0 + tr);
    c.lineTo(x1, y1 - br);
    if (br) c.quadraticCurveTo(x1, y1, x1 - br, y1);
    c.lineTo(x0 + bl, y1);
    if (bl) c.quadraticCurveTo(x0, y1, x0, y1 - bl);
    c.lineTo(x0, y0 + tl);
    if (tl) c.quadraticCurveTo(x0, y0, x0 + tl, y0);
    c.closePath();
  }

  function drawWater(c, t) {
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const tile = grid[r][col];
        if (!tile || tile.type !== 'water') continue;
        const x = col * TILE, y = r * TILE;
        const n = r > 0 && grid[r - 1][col] && grid[r - 1][col].type === 'water';
        const s = r < ROWS - 1 && grid[r + 1][col] && grid[r + 1][col].type === 'water';
        const w = col > 0 && grid[r][col - 1] && grid[r][col - 1].type === 'water';
        const e = col < COLS - 1 && grid[r][col + 1] && grid[r][col + 1].type === 'water';

        c.save();
        waterPath(c, x, y, TILE, n, e, s, w);
        // 泥岸阴影
        c.strokeStyle = 'rgba(26,22,14,0.5)';
        c.lineWidth = 6;
        c.lineJoin = 'round';
        c.stroke();
        // 水体
        const g = c.createLinearGradient(x, y, x + TILE, y + TILE);
        g.addColorStop(0, '#326b70');
        g.addColorStop(0.55, '#27555f');
        g.addColorStop(1, '#1e4351');
        c.fillStyle = g;
        c.fill();

        c.save();
        c.clip();
        // 水纹
        c.lineCap = 'round';
        for (let k = 0; k < 4; k++) {
          const yy = y + 7 + k * 10 + Math.sin(t * 0.85 + col * 0.9 + r * 0.5 + k * 1.7) * 2.2;
          const xx = x + Math.sin(t * 0.7 + col + k * 2.1 + r) * 5;
          const a = 0.1 + 0.12 * (0.5 + 0.5 * Math.sin(t * 1.25 + k + col * 0.7 + r));
          c.strokeStyle = 'rgba(205,238,234,' + a.toFixed(3) + ')';
          c.lineWidth = 1.3;
          c.beginPath();
          c.moveTo(xx + 4, yy);
          c.quadraticCurveTo(xx + 13, yy - 2.3, xx + 22, yy);
          c.stroke();
        }
        c.beginPath();
        c.moveTo(x + 20, yy0Helper(y, t, r, col));
        c.quadraticCurveTo(x + 28, yy0Helper(y, t, r, col) - 2, x + 36, yy0Helper(y, t, r, col));
        c.stroke();
        // 水面高光
        const gl = 0.5 + 0.5 * Math.sin(t * 2.1 + col * 2.3 + r * 1.9);
        c.fillStyle = 'rgba(235,248,240,' + (0.16 * gl).toFixed(3) + ')';
        c.beginPath();
        c.ellipse(x + 12 + mod(col * 13 + r * 7, 16), y + 12 + mod(r * 11 + col * 5, 18), 3.2, 1.1, -0.3, 0, TAU);
        c.fill();
        c.restore();

        // 岸边高光
        c.strokeStyle = 'rgba(214,234,224,0.26)';
        c.lineWidth = 1.2;
        c.stroke();
        c.restore();
      }
    }
  }

  function yy0Helper(y, t, r, col) {
    return y + 34 + Math.sin(t * 0.8 + col * 0.8 + r + 2.4) * 2;
  }

  function drawObstacleShadows(c) {
    c.fillStyle = 'rgba(12,11,6,0.3)';
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const t = grid[r][col];
        if (t && (t.type === 'brick' || t.type === 'steel')) {
          c.fillRect(col * TILE + 3.2, r * TILE + 4.2, TILE, TILE);
        }
      }
    }
  }

  function drawTiles(c) {
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const t = grid[r][col];
        if (!t) continue;
        const x = col * TILE, y = r * TILE;
        if (t.type === 'brick') {
          const img = sprites.brick[t.hp <= 1 ? 1 : 0][t.variant];
          c.drawImage(img, x, y, TILE, TILE);
        } else if (t.type === 'steel') {
          c.drawImage(sprites.steel[t.variant], x, y, TILE, TILE);
        }
      }
    }
  }

  function drawTileFlashes(c) {
    for (let i = 0; i < tileFlashes.length; i++) {
      const f = tileFlashes[i];
      const k = clamp(f.life / f.max, 0, 1);
      c.fillStyle = 'rgba(255,236,200,' + (0.5 * k).toFixed(3) + ')';
      c.fillRect(f.c * TILE, f.r * TILE, TILE, TILE);
    }
  }

  function drawBushes(c, t) {
    for (let r = 0; r < ROWS; r++) {
      for (let col = 0; col < COLS; col++) {
        const tile = grid[r][col];
        if (!tile || tile.type !== 'bush') continue;
        const x = col * TILE, y = r * TILE;
        const sway = Math.sin(t * 1.25 + col * 0.65 + r * 0.85) * 0.9;
        c.drawImage(sprites.bush[tile.variant], x - 4 + sway, y - 4 + sway * 0.5, 48, 48);
      }
    }
  }

  function drawTank(c, t) {
    const art = ART[t.kind];
    const col = art.colors;
    const isP = !!t.isPlayer;
    const hL = art.hullL, hW = art.hullW, tw = art.treadW, tl = art.treadL;
    const ty = hW / 2 + tw / 2 + 0.5;
    const tr = art.turretR, L = art.barrelLen, bw = art.barrelW;

    let alpha = 1;
    if (t.spawnT > 0) alpha = clamp(1.18 - (t.spawnT / 0.85) * 1.12, 0.08, 1);

    c.save();
    c.globalAlpha = alpha;

    // ---- 地面投影 ----
    c.save();
    c.translate(t.x + 4.5, t.y + 5.5);
    c.rotate(t.hullAngle);
    c.fillStyle = 'rgba(10,10,6,0.30)';
    roundRect(c, -tl / 2 - 0.5, -ty - tw / 2 - 0.8, tl + 1, (ty + tw / 2 + 0.8) * 2, 5);
    c.fill();
    c.rotate(t.turretAngle - t.hullAngle);
    c.fillRect(6, -bw * 0.46, L - 6, bw * 0.96 + 1.4);
    c.beginPath();
    c.ellipse(-tr * 0.06, 0, tr * 1.06, tr * 0.92, 0, 0, TAU);
    c.fill();
    c.restore();

    // ---- 玩家识别环 ----
    if (isP) {
      c.save();
      c.translate(t.x, t.y);
      c.strokeStyle = 'rgba(244,228,190,0.34)';
      c.lineWidth = 1.3;
      c.setLineDash([7, 6]);
      c.lineDashOffset = -animTime * 13;
      c.beginPath();
      c.arc(0, 0, tl / 2 + 5.5, 0, TAU);
      c.stroke();
      c.restore();
    }

    /* ======================= 车体 ======================= */
    c.save();
    c.translate(t.x, t.y);
    c.rotate(t.hullAngle);

    // 履带
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const yc = side * ty;
      c.fillStyle = col.tread;
      roundRect(c, -tl / 2, yc - tw / 2, tl, tw, 2.6);
      c.fill();

      c.save();
      roundRect(c, -tl / 2, yc - tw / 2, tl, tw, 2.6);
      c.clip();
      const step = 6.2;
      const off = mod(-t.treadPhase, step);
      for (let x = -tl / 2 - step + off; x < tl / 2 + step; x += step) {
        c.fillStyle = 'rgba(0,0,0,0.42)';
        c.fillRect(x, yc - tw / 2, 1.4, tw);
        c.fillStyle = col.treadHi;
        c.globalAlpha = 0.5;
        c.fillRect(x + 1.5, yc - tw / 2 + 1.1, 3.3, 1.3);
        c.fillRect(x + 1.5, yc + tw / 2 - 2.4, 3.3, 1.3);
        c.globalAlpha = 1;
      }
      const tg = c.createLinearGradient(0, yc - tw / 2, 0, yc + tw / 2);
      tg.addColorStop(0, side < 0 ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.36)');
      tg.addColorStop(0.5, 'rgba(0,0,0,0)');
      tg.addColorStop(1, side < 0 ? 'rgba(0,0,0,0.36)' : 'rgba(255,255,255,0.1)');
      c.fillStyle = tg;
      c.fillRect(-tl / 2, yc - tw / 2, tl, tw);
      c.restore();

      c.strokeStyle = 'rgba(8,9,7,0.8)';
      c.lineWidth = 1;
      roundRect(c, -tl / 2, yc - tw / 2, tl, tw, 2.6);
      c.stroke();
    }

    // 车体底色
    const hg = c.createLinearGradient(0, -hW / 2, 0, hW / 2);
    hg.addColorStop(0, col.light);
    hg.addColorStop(0.28, col.base);
    hg.addColorStop(0.78, col.mid);
    hg.addColorStop(1, col.dark);
    c.fillStyle = hg;
    roundRect(c, -hL / 2, -hW / 2, hL, hW, 4.5);
    c.fill();

    // 迷彩斑块
    c.save();
    roundRect(c, -hL / 2, -hW / 2, hL, hW, 4.5);
    c.clip();
    c.fillStyle = col.patchA;
    c.globalAlpha = 0.82;
    c.beginPath();
    c.ellipse(-hL * 0.22, -hW * 0.24, hL * 0.2, hW * 0.34, -0.5, 0, TAU);
    c.fill();
    c.fillStyle = col.patchB;
    c.globalAlpha = 0.78;
    c.beginPath();
    c.ellipse(hL * 0.22, hW * 0.24, hL * 0.18, hW * 0.3, -0.4, 0, TAU);
    c.fill();
    c.fillStyle = col.dark;
    c.globalAlpha = 0.3;
    c.beginPath();
    c.ellipse(-hL * 0.04, hW * 0.38, hL * 0.28, hW * 0.2, 0, 0, TAU);
    c.fill();
    c.globalAlpha = 1;
    c.restore();

    // 轮廓与内高光
    c.lineWidth = 1.2;
    c.strokeStyle = col.outline;
    roundRect(c, -hL / 2, -hW / 2, hL, hW, 4.5);
    c.stroke();
    c.lineWidth = 0.8;
    c.strokeStyle = 'rgba(255,250,225,0.18)';
    roundRect(c, -hL / 2 + 1.2, -hW / 2 + 1.2, hL - 2.4, hW - 2.4, 3.6);
    c.stroke();

    // 挡泥板 + 工具箱
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const fy = side * (hW / 2 + 0.9);
      c.fillStyle = col.dark;
      roundRect(c, -hL * 0.43, fy - 2.3, hL * 0.86, 4.6, 2.1);
      c.fill();
      c.strokeStyle = 'rgba(8,9,7,0.6)';
      c.lineWidth = 0.8;
      roundRect(c, -hL * 0.43, fy - 2.3, hL * 0.86, 4.6, 2.1);
      c.stroke();
      c.fillStyle = 'rgba(255,250,230,0.15)';
      c.fillRect(-hL * 0.36, side < 0 ? fy - 1.8 : fy + 1.1, hL * 0.72, 0.8);
      // 工具箱
      const boxX = -hL * 0.31;
      c.fillStyle = col.base;
      c.fillRect(boxX, fy - 1.8, 8.5, 3.6);
      c.strokeStyle = 'rgba(0,0,0,0.45)';
      c.lineWidth = 0.6;
      c.strokeRect(boxX, fy - 1.8, 8.5, 3.6);
      c.fillStyle = 'rgba(255,250,225,0.2)';
      c.fillRect(boxX + 0.8, side < 0 ? fy - 1.4 : fy + 0.3, 6.8, 0.7);
    }

    // 首上装甲接缝
    c.strokeStyle = 'rgba(0,0,0,0.34)';
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(hL / 2 - 7.5, -hW / 2 + 2.4); c.lineTo(hL / 2 - 7.5, hW / 2 - 2.4); c.stroke();
    c.strokeStyle = 'rgba(255,250,225,0.14)';
    c.beginPath(); c.moveTo(hL / 2 - 6.3, -hW / 2 + 2.4); c.lineTo(hL / 2 - 6.3, hW / 2 - 2.4); c.stroke();

    // 驾驶舱盖
    c.fillStyle = col.dark;
    roundRect(c, hL / 2 - 7.2, -3.6, 5.6, 7.2, 1.6);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 0.7;
    c.stroke();
    c.fillStyle = 'rgba(255,250,225,0.2)';
    c.fillRect(hL / 2 - 6.2, -2.8, 3.6, 1);

    // 前灯 + 拖钩
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1;
      const ly = side * (hW / 2 - 3.6);
      if (hW >= 22) {
        c.fillStyle = '#1d1c17';
        c.beginPath(); c.arc(hL / 2 - 4.2, ly, 2.3, 0, TAU); c.fill();
        c.fillStyle = 'rgba(255,232,170,0.88)';
        c.beginPath(); c.arc(hL / 2 - 4.2, ly, 1.2, 0, TAU); c.fill();
      }
      c.strokeStyle = col.metal;
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(hL / 2 - 0.4, side * (hW / 2 - 3), 1.8, 0, TAU);
      c.stroke();
    }

    // 后部发动机舱
    const deckX = -hL / 2 + 2.5;
    const deckW = 8.6;
    const deckY = -hW / 2 + 3.1;
    const deckH = hW - 6.2;
    c.fillStyle = 'rgba(10,12,8,0.44)';
    roundRect(c, deckX, deckY, deckW, deckH, 1.6);
    c.fill();
    c.strokeStyle = 'rgba(255,250,230,0.15)';
    c.lineWidth = 0.6;
    for (let i = 0; i < 4; i++) {
      const gy = deckY + 1.7 + i * ((deckH - 3.4) / 3);
      c.beginPath(); c.moveTo(deckX + 1.3, gy); c.lineTo(deckX + deckW - 1.3, gy); c.stroke();
    }
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 0.7;
    c.beginPath(); c.moveTo(deckX + deckW / 2, deckY + 0.8); c.lineTo(deckX + deckW / 2, deckY + deckH - 0.8); c.stroke();

    // 排气管
    c.fillStyle = col.metal;
    c.fillRect(-hL / 2 - 1.2, -hW / 2 + 2.8, 2.5, 3.1);
    c.fillRect(-hL / 2 - 1.2, hW / 2 - 5.9, 2.5, 3.1);

    // 铆钉
    c.fillStyle = 'rgba(255,248,220,0.24)';
    const rivetPts = [[hL / 2 - 13, -hW / 2 + 3], [hL / 2 - 13, hW / 2 - 3], [-hL / 2 + 14, -hW / 2 + 3], [-hL / 2 + 14, hW / 2 - 3]];
    for (let i = 0; i < rivetPts.length; i++) {
      c.beginPath(); c.arc(rivetPts[i][0], rivetPts[i][1], 0.9, 0, TAU); c.fill();
    }

    // 战损熏痕
    const dmg = 1 - t.hp / t.maxHp;
    if (dmg > 0.24) {
      const off = ((t.hitCount || 0) % 3 - 1) * 3;
      c.fillStyle = 'rgba(18,15,12,' + (0.24 + 0.42 * dmg).toFixed(3) + ')';
      c.beginPath();
      c.ellipse(-hL * 0.1 + off, (t.hitCount % 2 ? 1 : -1) * 3.4, 4.6 + dmg * 4.2, 3.2 + dmg * 1.8, 0.5, 0, TAU);
      c.fill();
    }

    c.restore(); // 车体变换结束

    /* ======================= 炮塔 ======================= */
    c.save();
    c.translate(t.x, t.y);
    c.rotate(t.turretAngle);
    c.translate(-(t.recoil || 0) * 3.4, 0);

    // 天线
    const antSway = Math.sin(animTime * 2.6 + t.seed) * 2.6;
    c.strokeStyle = 'rgba(20,20,15,0.85)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.moveTo(-tr * 0.55, tr * 0.55);
    c.quadraticCurveTo(-tr * 0.95, tr * 0.9 + antSway, -tr * 0.72 - 9, tr * 0.78 + antSway * 1.2);
    c.stroke();
    c.fillStyle = col.accent;
    c.beginPath();
    c.arc(-tr * 0.72 - 9, tr * 0.78 + antSway * 1.2, 1.15, 0, TAU);
    c.fill();

    // 炮管
    const bg = c.createLinearGradient(0, -bw / 2 - 0.6, 0, bw / 2 + 0.6);
    bg.addColorStop(0, col.metalHi);
    bg.addColorStop(0.35, col.metal);
    bg.addColorStop(0.7, col.metal);
    bg.addColorStop(1, col.metalHi);
    const mbW = art.muzzle ? 9 : 5;
    c.fillStyle = bg;
    roundRect(c, 2, -bw / 2, L - 6 - 2, bw, 1.6);
    c.fill();
    c.strokeStyle = 'rgba(8,9,8,0.82)';
    c.lineWidth = 0.9;
    roundRect(c, 2, -bw / 2, L - 6 - 2, bw, 1.6);
    c.stroke();
    c.fillStyle = 'rgba(255,250,235,0.22)';
    c.fillRect(6, -bw / 2 + 0.8, L - 19, 0.9);
    // 加固环
    c.fillStyle = col.dark;
    c.fillRect(L * 0.4, -bw / 2 - 1, 3.8, bw + 2);
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 0.6;
    c.strokeRect(L * 0.4, -bw / 2 - 1, 3.8, bw + 2);
    // 炮口制退器
    c.fillStyle = col.metal;
    roundRect(c, L - mbW, -bw / 2 - 1.8, mbW, bw + 3.6, 1.5);
    c.fill();
    c.strokeStyle = 'rgba(8,9,8,0.85)';
    c.lineWidth = 0.9;
    roundRect(c, L - mbW, -bw / 2 - 1.8, mbW, bw + 3.6, 1.5);
    c.stroke();
    c.fillStyle = 'rgba(6,7,6,0.85)';
    c.fillRect(L - mbW + 1.6, -bw / 2 - 0.3, 1.5, bw + 0.6);
    c.fillRect(L - 3.4, -bw / 2 - 0.3, 1.4, bw + 0.6);
    c.fillStyle = col.metalHi;
    c.fillRect(L - mbW + 0.7, -bw / 2 - 1.2, mbW - 1.4, 0.9);

    // 防盾
    c.fillStyle = col.dark;
    roundRect(c, tr * 0.42, -bw / 2 - 3.2, 8.6, bw + 6.4, 2.2);
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.55)';
    c.lineWidth = 0.8;
    c.stroke();
    c.fillStyle = 'rgba(255,250,225,0.16)';
    c.fillRect(tr * 0.42 + 1, -bw / 2 - 2.2, 6, 1);

    // 炮塔本体
    c.beginPath();
    if (t.kind === 'heavy') {
      c.moveTo(-tr * 1.12, -tr * 0.58);
      c.quadraticCurveTo(-tr * 1.26, 0, -tr * 1.12, tr * 0.58);
      c.lineTo(tr * 0.42, tr * 0.76);
      c.quadraticCurveTo(tr * 0.92, tr * 0.62, tr * 0.98, tr * 0.34);
      c.lineTo(tr * 0.98, -tr * 0.34);
      c.quadraticCurveTo(tr * 0.92, -tr * 0.62, tr * 0.42, -tr * 0.76);
      c.closePath();
    } else {
      c.ellipse(-tr * 0.08, 0, tr * 1.02, tr * 0.86, 0, 0, TAU);
    }
    const tg2 = c.createLinearGradient(-tr * 0.4, -tr * 0.9, tr * 0.5, tr * 0.9);
    tg2.addColorStop(0, col.light);
    tg2.addColorStop(0.32, col.base);
    tg2.addColorStop(0.78, col.mid);
    tg2.addColorStop(1, col.dark);
    c.fillStyle = tg2;
    c.fill();

    c.save();
    c.clip();
    c.fillStyle = col.patchB;
    c.globalAlpha = 0.72;
    c.beginPath();
    c.ellipse(-tr * 0.55, tr * 0.3, tr * 0.42, tr * 0.5, 0.5, 0, TAU);
    c.fill();
    c.fillStyle = col.patchA;
    c.globalAlpha = 0.68;
    c.beginPath();
    c.ellipse(tr * 0.45, -tr * 0.32, tr * 0.34, tr * 0.4, -0.4, 0, TAU);
    c.fill();
    c.globalAlpha = 1;
    c.restore();
    c.strokeStyle = col.outline;
    c.lineWidth = 1.2;
    c.stroke();

    if (t.kind === 'heavy') {
      c.strokeStyle = 'rgba(255,250,225,0.16)';
      c.lineWidth = 0.8;
      c.beginPath(); c.moveTo(-tr * 0.75, -tr * 0.52); c.lineTo(-tr * 0.75, tr * 0.52); c.stroke();
      c.beginPath(); c.moveTo(-tr * 0.35, -tr * 0.72); c.lineTo(-tr * 0.35, tr * 0.72); c.stroke();
    }

    // 炮塔高光弧
    c.strokeStyle = 'rgba(255,250,225,0.28)';
    c.lineWidth = 1.1;
    c.beginPath();
    c.ellipse(-tr * 0.08, 0, tr * 0.86, tr * 0.72, 0, Math.PI * 1.05, Math.PI * 1.6);
    c.stroke();

    // 车长舱盖
    c.fillStyle = col.dark;
    c.beginPath(); c.arc(-tr * 0.34, -tr * 0.28, tr * 0.34, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.6)';
    c.lineWidth = 0.8;
    c.stroke();
    c.fillStyle = 'rgba(255,250,230,0.17)';
    c.beginPath(); c.arc(-tr * 0.4, -tr * 0.34, tr * 0.22, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)';
    c.lineWidth = 0.6;
    c.beginPath(); c.moveTo(-tr * 0.55, -tr * 0.42); c.lineTo(-tr * 0.2, -tr * 0.12); c.stroke();

    // 识别标记：玩家五角星 / 敌方红色菱形
    const ex = tr * 0.12, ey = tr * 0.2;
    if (isP) {
      drawStar(c, ex, ey, Math.min(5.6, tr * 0.46), Math.min(2.4, tr * 0.2), 5, -Math.PI / 2, 'rgba(15,18,10,0.5)', col.accent, 1.2);
    } else {
      const ds = Math.min(4.2, tr * 0.34);
      c.save();
      c.translate(ex, ey);
      c.rotate(Math.PI / 4);
      c.fillStyle = 'rgba(10,10,10,0.55)';
      c.fillRect(-ds - 1.2, -ds - 1.2, (ds + 1.2) * 2, (ds + 1.2) * 2);
      c.fillStyle = col.accent;
      c.fillRect(-ds, -ds, ds * 2, ds * 2);
      c.fillStyle = 'rgba(255,255,255,0.3)';
      c.fillRect(-ds, -ds, ds * 2, 1.2);
      c.restore();
    }

    // 炮塔铆钉
    c.fillStyle = 'rgba(255,250,225,0.3)';
    const trv = [[-tr * 0.7, -tr * 0.2], [-tr * 0.7, tr * 0.2], [-tr * 0.1, -tr * 0.62], [-tr * 0.1, tr * 0.62]];
    for (let i = 0; i < trv.length; i++) {
      c.beginPath(); c.arc(trv[i][0], trv[i][1], 0.8, 0, TAU); c.fill();
    }

    // 炮口焰
    if (t.muzzleFlash > 0) {
      const k = clamp(t.muzzleFlash / 0.07, 0, 1);
      const fx = L + 2;
      c.save();
      c.globalCompositeOperation = 'lighter';
      const fg = c.createRadialGradient(fx, 0, 0, fx, 0, 30 * k + 12);
      fg.addColorStop(0, 'rgba(255,245,210,' + (0.95 * k).toFixed(3) + ')');
      fg.addColorStop(0.3, 'rgba(255,190,90,' + (0.85 * k).toFixed(3) + ')');
      fg.addColorStop(1, 'rgba(255,120,40,0)');
      c.fillStyle = fg;
      c.beginPath(); c.arc(fx, 0, 30 * k + 12, 0, TAU); c.fill();
      c.fillStyle = 'rgba(255,235,180,' + (0.92 * k).toFixed(3) + ')';
      c.beginPath();
      c.moveTo(fx - 2, -5 * k - 2); c.lineTo(fx + 26 * k + 8, 0); c.lineTo(fx - 2, 5 * k + 2); c.lineTo(fx + 4, 0);
      c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(fx - 2, -10 * k - 2); c.lineTo(fx + 8 * k + 2, -7 * k); c.lineTo(fx + 3, 0);
      c.closePath(); c.fill();
      c.beginPath();
      c.moveTo(fx - 2, 10 * k + 2); c.lineTo(fx + 8 * k + 2, 7 * k); c.lineTo(fx + 3, 0);
      c.closePath(); c.fill();
      c.restore();
    }

    c.restore(); // 炮塔结束

    // 命中闪光
    if (t.flash > 0) {
      const f = clamp(t.flash / 0.2, 0, 1);
      c.save();
      c.globalCompositeOperation = 'lighter';
      const fg2 = c.createRadialGradient(t.x, t.y, 2, t.x, t.y, 31);
      fg2.addColorStop(0, 'rgba(255,225,170,' + (0.75 * f).toFixed(3) + ')');
      fg2.addColorStop(1, 'rgba(255,180,100,0)');
      c.fillStyle = fg2;
      c.beginPath(); c.arc(t.x, t.y, 31, 0, TAU); c.fill();
      c.restore();
    }

    // 敌方出生护盾 / 玩家无敌护盾
    if (t.spawnT > 0) {
      c.save();
      c.translate(t.x, t.y);
      c.rotate(animTime * 3);
      c.strokeStyle = 'rgba(242,205,140,' + (0.45 + 0.3 * Math.sin(animTime * 14)).toFixed(3) + ')';
      c.lineWidth = 1.6;
      c.setLineDash([5, 5]);
      c.beginPath(); c.arc(0, 0, tl / 2 + 6, 0, TAU); c.stroke();
      c.restore();
    } else if (isP && t.invuln > 0) {
      c.save();
      c.translate(t.x, t.y);
      c.rotate(-animTime * 2.6);
      c.strokeStyle = 'rgba(242,225,185,' + (0.4 + 0.25 * Math.sin(animTime * 12)).toFixed(3) + ')';
      c.lineWidth = 1.8;
      c.setLineDash([9, 7]);
      c.beginPath(); c.arc(0, 0, tl / 2 + 7, 0, TAU); c.stroke();
      c.restore();
    }

    c.restore(); // alpha 结束
  }

  function drawAimGuide(c) {
    const p = player;
    if (!p || !p.alive) return;
    const a = p.turretAngle;
    const dx = Math.cos(a), dy = Math.sin(a);
    const art = ART.player;
    const startX = p.x + dx * (art.barrelLen + 4);
    const startY = p.y + dy * (art.barrelLen + 4);
    let maxD = 270;
    let hitEnemy = false;
    let hitWall = false;
    for (let d = 0; d <= 270; d += 4) {
      const px = startX + dx * d, py = startY + dy * d;
      if (px < 2 || px > WORLD_W - 2 || py < 2 || py > WORLD_H - 2) {
        maxD = d; hitWall = true; break;
      }
      const t = tileAtPx(px, py);
      if (t && (t.type === 'brick' || t.type === 'steel')) {
        maxD = d; hitWall = true; break;
      }
      let found = false;
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!e.alive || e.spawnT > 0) continue;
        const rr = e.radius + 2;
        const ex = e.x - px, ey = e.y - py;
        if (ex * ex + ey * ey < rr * rr) { found = true; break; }
      }
      if (found) { maxD = d; hitEnemy = true; break; }
    }

    c.save();
    c.lineCap = 'round';
    c.strokeStyle = hitEnemy ? 'rgba(255,142,90,0.66)' : 'rgba(246,228,188,0.36)';
    c.lineWidth = 1.5;
    c.setLineDash([2, 8]);
    c.lineDashOffset = -animTime * 28;
    c.beginPath();
    c.moveTo(startX + dx * 8, startY + dy * 8);
    c.lineTo(startX + dx * Math.max(8, maxD - 10), startY + dy * Math.max(8, maxD - 10));
    c.stroke();
    c.setLineDash([]);

    const rx = startX + dx * maxD;
    const ry = startY + dy * maxD;
    const pulse = 1 + Math.sin(animTime * 6) * 0.08;
    c.strokeStyle = hitEnemy ? 'rgba(255,155,98,0.96)' : hitWall ? 'rgba(246,228,188,0.46)' : 'rgba(246,228,188,0.82)';
    c.lineWidth = 1.6;
    c.beginPath(); c.arc(rx, ry, 6.6 * pulse, 0, TAU); c.stroke();
    c.beginPath();
    c.moveTo(rx - 12, ry); c.lineTo(rx - 7, ry);
    c.moveTo(rx + 7, ry); c.lineTo(rx + 12, ry);
    c.moveTo(rx, ry - 12); c.lineTo(rx, ry - 7);
    c.moveTo(rx, ry + 7); c.lineTo(rx, ry + 12);
    c.stroke();
    if (hitEnemy) {
      c.fillStyle = 'rgba(255,155,98,0.95)';
      c.beginPath(); c.arc(rx, ry, 1.7, 0, TAU); c.fill();
    }
    c.restore();
  }

  function drawBullets(c) {
    for (let i = 0; i < bullets.length; i++) {
      const b = bullets[i];
      if (b.dead) continue;
      const isP = b.owner === 'player';
      const ang = Math.atan2(b.vy, b.vx);
      c.save();
      c.translate(b.x, b.y);
      c.rotate(ang);
      // 尾迹
      const len = isP ? 24 : 19;
      const grad = c.createLinearGradient(-len, 0, 5, 0);
      if (isP) {
        grad.addColorStop(0, 'rgba(255,196,104,0)');
        grad.addColorStop(0.6, 'rgba(255,205,120,0.38)');
        grad.addColorStop(1, 'rgba(255,238,196,0.9)');
      } else {
        grad.addColorStop(0, 'rgba(255,104,58,0)');
        grad.addColorStop(0.6, 'rgba(255,120,70,0.38)');
        grad.addColorStop(1, 'rgba(255,170,110,0.9)');
      }
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(-len, 0);
      c.lineTo(-len * 0.4, -2.7);
      c.lineTo(4.5, -2.5);
      c.lineTo(4.5, 2.5);
      c.lineTo(-len * 0.4, 2.7);
      c.closePath();
      c.fill();
      // 光晕
      c.globalCompositeOperation = 'lighter';
      const gl = c.createRadialGradient(0, 0, 0, 0, 0, 14);
      if (isP) {
        gl.addColorStop(0, 'rgba(255,225,160,0.72)');
        gl.addColorStop(1, 'rgba(255,160,80,0)');
      } else {
        gl.addColorStop(0, 'rgba(255,140,90,0.68)');
        gl.addColorStop(1, 'rgba(255,110,60,0)');
      }
      c.fillStyle = gl;
      c.beginPath(); c.arc(0, 0, 14, 0, TAU); c.fill();
      c.globalCompositeOperation = 'source-over';
      // 弹体
      c.fillStyle = isP ? '#fff3d6' : '#ffd2b2';
      c.beginPath(); c.ellipse(1, 0, 6, 2.6, 0, 0, TAU); c.fill();
      c.fillStyle = isP ? '#d99a3d' : '#cc4b2d';
      c.beginPath(); c.ellipse(4.3, 0, 2.3, 1.9, 0, 0, TAU); c.fill();
      c.restore();
    }
  }

  function drawParticles(c) {
    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      const k = clamp(p.life / p.maxLife, 0, 1);
      if (p.type === 'smoke') {
        c.fillStyle = 'rgba(' + p.color + ',' + (p.alpha * k).toFixed(3) + ')';
        c.beginPath();
        c.arc(p.x, p.y, p.size, 0, TAU);
        c.fill();
      } else if (p.type === 'glow') {
        c.save();
        c.globalCompositeOperation = 'lighter';
        const g = c.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        g.addColorStop(0, 'rgba(' + p.color + ',' + (p.alpha * k).toFixed(3) + ')');
        g.addColorStop(0.4, 'rgba(' + p.color + ',' + (p.alpha * 0.55 * k).toFixed(3) + ')');
        g.addColorStop(1, 'rgba(' + p.color + ',0)');
        c.fillStyle = g;
        c.beginPath(); c.arc(p.x, p.y, p.size, 0, TAU); c.fill();
        c.restore();
      } else if (p.type === 'ring') {
        const ease = 1 - k;
        const rr = p.r0 + (p.r1 - p.r0) * (1 - (1 - ease) * (1 - ease));
        c.strokeStyle = 'rgba(' + p.color + ',' + (p.alpha * k).toFixed(3) + ')';
        c.lineWidth = Math.max(0.6, p.lineWidth * (0.4 + 0.6 * k));
        c.beginPath(); c.arc(p.x, p.y, rr, 0, TAU); c.stroke();
      } else if (p.type === 'spark') {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = 'rgba(' + p.color + ',' + (0.95 * k).toFixed(3) + ')';
        c.lineWidth = Math.max(0.5, p.lineWidth * k);
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(p.x, p.y);
        c.lineTo(p.x - p.vx * 0.034, p.y - p.vy * 0.034);
        c.stroke();
        c.fillStyle = 'rgba(255,246,220,' + (0.8 * k).toFixed(3) + ')';
        c.beginPath(); c.arc(p.x, p.y, Math.max(0.6, p.lineWidth * 0.6), 0, TAU); c.fill();
        c.restore();
      } else if (p.type === 'debris') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillStyle = 'rgba(' + p.color + ',' + (0.95 * Math.min(1, k * 2)).toFixed(3) + ')';
        c.fillRect(-p.size / 2, -p.size * 0.36, p.size, p.size * 0.72);
        c.fillStyle = 'rgba(255,240,215,' + (0.16 * k).toFixed(3) + ')';
        c.fillRect(-p.size / 2, -p.size * 0.36, p.size, Math.max(0.6, p.size * 0.18));
        c.restore();
      } else if (p.type === 'leaf') {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.fillStyle = 'rgba(' + p.color + ',' + (p.alpha * k).toFixed(3) + ')';
        c.beginPath();
        c.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, TAU);
        c.fill();
        c.restore();
      } else if (p.type === 'text') {
        c.save();
        c.font = '700 ' + (p.size || 15) + 'px Bahnschrift, "Microsoft YaHei", sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.lineJoin = 'round';
        c.lineWidth = 3.4;
        c.strokeStyle = 'rgba(14,15,10,' + (0.72 * Math.min(1, k * 1.6)).toFixed(3) + ')';
        c.strokeText(p.text, p.x, p.y);
        c.fillStyle = 'rgba(' + p.color + ',' + Math.min(1, k * 1.7).toFixed(3) + ')';
        c.fillText(p.text, p.x, p.y);
        c.restore();
      }
    }
  }

  function drawPlayerMarker(c) {
    if (!player || !player.alive) return;
    const bob = Math.sin(animTime * 4.2) * 1.8;
    const cx = clamp(player.x, 14, WORLD_W - 14);
    const cy = clamp(player.y - 44 + bob, 12, WORLD_H - 10);
    c.save();
    c.translate(cx, cy);
    c.fillStyle = 'rgba(12,14,10,0.55)';
    c.beginPath();
    c.moveTo(-7.5, -7); c.lineTo(7.5, -7); c.lineTo(0, 3.5); c.closePath(); c.fill();
    c.fillStyle = '#f2e4c2';
    c.beginPath();
    c.moveTo(-5, -5); c.lineTo(5, -5); c.lineTo(0, 2.2); c.closePath(); c.fill();
    c.restore();
  }

  function drawVignette(c) {
    const vg = c.createRadialGradient(WORLD_W / 2, WORLD_H / 2, WORLD_H * 0.38, WORLD_W / 2, WORLD_H / 2, WORLD_H * 0.82);
    vg.addColorStop(0, 'rgba(12,12,8,0)');
    vg.addColorStop(1, 'rgba(12,12,8,0.32)');
    c.fillStyle = vg;
    c.fillRect(0, 0, WORLD_W, WORLD_H);
  }

  function render() {
    const c = ctx;
    const sx = dom.canvas.width / WORLD_W;
    const sy = dom.canvas.height / WORLD_H;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';

    let shx = 0, shy = 0;
    if (shake > 0.05) {
      shx = (Math.random() * 2 - 1) * shake;
      shy = (Math.random() * 2 - 1) * shake;
    }
    c.setTransform(sx, 0, 0, sy, shx * sx, shy * sy);

    if (groundCanvas) c.drawImage(groundCanvas, 0, 0, WORLD_W, WORLD_H);
    drawWater(c, animTime);
    drawObstacleShadows(c);
    drawTiles(c);
    drawTileFlashes(c);

    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].alive) drawTank(c, enemies[i]);
    }
    if (player && player.alive) drawTank(c, player);

    drawBushes(c, animTime);

    if ((state === 'playing' || state === 'paused') && player && player.alive) drawAimGuide(c);
    drawBullets(c);
    drawParticles(c);
    if (player && player.alive && (state === 'playing' || state === 'paused')) drawPlayerMarker(c);
    drawVignette(c);

    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  /* ========================================================================
     15. HUD 与浮层界面
     ======================================================================== */

  function setText(el, val) {
    if (!el) return;
    const s = String(val);
    if (el._txt !== s) {
      el._txt = s;
      el.textContent = s;
    }
  }

  function setWidth(el, val) {
    if (!el) return;
    if (el._w !== val) {
      el._w = val;
      el.style.width = val;
    }
  }

  function syncMuteUI() {
    const m = Sfx.isMuted();
    dom.soundBtn.textContent = m ? '音效 关' : '音效 开';
    dom.soundBtn.setAttribute('aria-pressed', m ? 'false' : 'true');
  }

  function normalizeTheme(v) {
    return v === 'light' ? 'light' : 'dark';
  }

  function syncThemeUI() {
    const isLight = currentTheme === 'light';
    if (dom.themeLabel) dom.themeLabel.textContent = isLight ? '白天模式' : '夜间模式';
    if (dom.themeBtn) {
      dom.themeBtn.setAttribute('aria-label', isLight
        ? '当前为白天模式，点击切换到夜间模式'
        : '当前为夜间模式，点击切换到白天模式');
    }
  }

  function applyTheme(theme, persist) {
    currentTheme = normalizeTheme(theme);
    document.documentElement.setAttribute('data-theme', currentTheme);
    if (persist !== false) {
      try { localStorage.setItem(THEME_KEY, currentTheme); } catch (e) { /* 忽略 */ }
    }
    syncThemeUI();
  }

  function toggleTheme() {
    applyTheme(currentTheme === 'light' ? 'dark' : 'light', true);
  }

  function setTurnStep(deg, persist) {
    let v = parseInt(deg, 10);
    if (TURN_STEP_OPTIONS.indexOf(v) < 0) v = TURN_STEP_DEFAULT;
    const changed = turnStepDeg !== v;
    turnStepDeg = v;
    if (persist !== false) {
      try { localStorage.setItem('tk-turn-step', String(v)); } catch (e) { /* 忽略 */ }
    }
    if (dom.turnStepSelect && dom.turnStepSelect.value !== String(v)) dom.turnStepSelect.value = String(v);
    if (dom.turnStepLabel) dom.turnStepLabel.textContent = v + '°';
    return changed;
  }

  function showToast(msg) {
    const el = dom.toast;
    if (!el) return;
    el.textContent = msg;
    el.classList.add('is-show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastTimer = 0;
      el.classList.remove('is-show');
    }, 2400);
  }

  // 清空本项目写入 localStorage 的全部键（tk- 前缀），便于一键重置历史数据
  function clearStoredKeys() {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf('tk-') === 0) keys.push(k);
      }
      for (let i = 0; i < keys.length; i++) localStorage.removeItem(keys[i]);
    } catch (e) { /* 本地存储不可用时忽略 */ }
  }

  // 一键清空历史数据：难度恢复默认「中等」、音效恢复开启、显示模式恢复夜间，并清除本地保存的全部记录
  function clearAllHistory() {
    Sfx.unlock();
    Sfx.setMuted(false);
    clearStoredKeys();
    applyTheme('dark', false);
    syncMuteUI();
    setTurnStep(TURN_STEP_DEFAULT, false);

    if (state === 'menu') {
      difficulty = 'normal';
      enemyCountOverride = null;
      resetDiffOnMenu = false;
      lives = diffCfg().lives;
      lastLivesSig = '';
      applyDifficultyUI();
      refreshMenuPreviewCounts();
      updateHUD();
      showToast('已清空历史数据：难度、敌军数量、炮口步进、音效与显示模式已恢复默认');
    } else if (state === 'gameover') {
      difficulty = 'normal';
      enemyCountOverride = null;
      resetDiffOnMenu = false;
      applyDifficultyUI();
      showGameOverOverlay();
      updateHUD();
      showToast('已清空历史数据：难度、敌军数量、炮口步进、音效与显示模式已恢复默认');
    } else if (state === 'victory') {
      difficulty = 'normal';
      enemyCountOverride = null;
      resetDiffOnMenu = false;
      applyDifficultyUI();
      showVictoryOverlay();
      updateHUD();
      showToast('已清空历史数据：难度、敌军数量、炮口步进、音效与显示模式已恢复默认');
    } else {
      // 战斗进行中：不打断当前关卡节奏，返回首页或下次打开时恢复默认设置
      resetDiffOnMenu = true;
      showToast('已清空历史数据，显示模式已恢复，当前战斗不受影响');
    }
    Sfx.ui();
  }

  function buildRoster() {
    const kinds = ['scout', 'medium', 'heavy'];
    dom.roster.innerHTML = kinds.map((kind) =>
      '<div class="roster-item" data-kind="' + kind + '"><i></i><span>' + ENEMY_SPECS[kind].short + '</span><strong id="roster-' + kind + '">×0</strong></div>'
    ).join('');
  }

  function updatePips() {
    const sig = state + '|' + levelIndex;
    if (sig === lastPipSig) return;
    lastPipSig = sig;
    let html = '';
    for (let i = 0; i < LEVELS.length; i++) {
      let cls = 'pip';
      if (state === 'victory') {
        cls += ' is-done';
      } else if (state === 'stageclear') {
        if (i <= levelIndex) cls += ' is-done';
        else if (i === levelIndex + 1) cls += ' is-active';
      } else {
        if (i < levelIndex) cls += ' is-done';
        else if (i === levelIndex) cls += ' is-active';
      }
      html += '<i class="' + cls + '"></i>';
    }
    dom.levelPips.innerHTML = html;
  }

  const STATUS_MAP = {
    menu: ['等待出击', ''],
    playing: ['战斗中', 'is-playing'],
    paused: ['已暂停', 'is-paused'],
    stageclear: ['防线突破', 'is-win'],
    victory: ['战役胜利', 'is-win'],
    gameover: ['作战失败', 'is-lose']
  };

  function updateHUD() {
    if (!level) return;
    updatePips();

    const st = STATUS_MAP[state] || STATUS_MAP.menu;
    setText(dom.topStatus, st[0]);
    const chipCls = 'status-chip' + (st[1] ? ' ' + st[1] : '');
    if (dom.statusChip.className !== chipCls) dom.statusChip.className = chipCls;

    const pauseLabel = state === 'paused' ? '继续' : '暂停';
    setText(dom.pauseBtn, pauseLabel);
    dom.pauseBtn.disabled = !(state === 'playing' || state === 'paused');

    let active = 0;
    for (let i = 0; i < enemies.length; i++) if (enemies[i].alive) active++;
    setText(dom.enemyLeft, pad(active + spawnQueue.length, 2));

    // 装甲
    const hp = player ? Math.max(0, Math.round(player.hp)) : 0;
    setText(dom.hpValue, hp);
    setWidth(dom.hpFill, hp + '%');
    dom.armorBar.setAttribute('aria-valuenow', String(hp));
    const armorCls = 'bar armor-bar' + (hp <= 30 ? ' is-danger' : hp <= 60 ? ' is-warn' : '');
    if (dom.armorBar.className !== armorCls) dom.armorBar.className = armorCls;

    // 火炮
    let ready = false, pct = 0, rtext = '离线';
    if (player && player.alive) {
      if (player.reload <= 0.001) {
        ready = true; pct = 100; rtext = '就绪';
      } else {
        pct = clamp(1 - player.reload / player.reloadMax, 0, 1) * 100;
        rtext = '装填中';
      }
    } else if (player) {
      rtext = pendingGameOver > 0 ? '离线' : lives > 0 ? '重编中' : '离线';
    }
    setText(dom.reloadState, rtext);
    dom.reloadState.classList.toggle('is-ready', ready);
    setWidth(dom.reloadFill, pct.toFixed(1) + '%');
    dom.reloadBar.classList.toggle('is-ready', ready);
    dom.reloadBar.setAttribute('aria-valuenow', String(Math.round(pct)));

    // 炮口方位
    if (player && player.alive) {
      let deg = ((player.turretAngle * 180 / Math.PI + 90) % 360 + 360) % 360;
      const names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
      setText(dom.aimDir, names[Math.round(deg / 45) % 8]);
      setText(dom.aimDeg, pad(Math.round(deg) % 360, 3) + '°');
    } else {
      setText(dom.aimDir, '—');
      setText(dom.aimDeg, '---°');
    }

    // 车组状态标签
    let crew = '装甲完好', crewCls = 'micro';
    if (!player || !player.alive) {
      crew = lives > 0 ? '车组重编中' : '全员阵亡';
      crewCls = 'micro is-danger';
    } else if (hp <= 30) {
      crew = '装甲告急'; crewCls = 'micro is-danger';
    } else if (hp <= 60) {
      crew = '装甲受损'; crewCls = 'micro is-warn';
    }
    setText(dom.crewState, crew);
    if (dom.crewState.className !== crewCls) dom.crewState.className = crewCls;

    // 剩余车组（按难度显示 5 / 3 / 2 个槽位）
    const maxLives = diffCfg().lives;
    const livesSig = lives + '|' + maxLives + '|' + difficulty;
    if (livesSig !== lastLivesSig) {
      lastLivesSig = livesSig;
      let h = '';
      for (let i = 0; i < maxLives; i++) h += '<i class="life-dot' + (i < lives ? ' is-filled' : '') + '"></i>';
      h += '<span class="lives-count">×' + lives + '</span>';
      dom.livesDots.innerHTML = h;
      dom.livesDots.setAttribute('aria-label', '剩余车组 ' + lives + ' / ' + maxLives);
    }

    // 战况
    setText(dom.battleStage, '第 ' + Math.min(levelIndex + 1, LEVELS.length) + ' / ' + LEVELS.length + ' 关');
    setText(dom.scoreValue, pad(score, 6));
    setText(dom.killValue, levelKills + ' / ' + levelTotal);

    const kinds = ['scout', 'medium', 'heavy'];
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i];
      const node = document.getElementById('roster-' + kind);
      if (!node) continue;
      const rem = Math.max(0, typeTotals[kind] - killByType[kind]);
      setText(node, '×' + rem);
      if (node.parentElement) node.parentElement.classList.toggle('is-zero', rem === 0);
    }
  }

  function statsBlock(items) {
    return '<div class="result-stats">' + items.map((it) =>
      '<div><span>' + it[0] + '</span><strong' + (it[2] ? ' class="' + it[2] + '"' : '') + '>' + it[1] + '</strong></div>'
    ).join('') + '</div>';
  }

  function showOverlay(html, primaryAction) {
    dom.overlay.innerHTML = html;
    dom.overlay.hidden = false;
    overlayAction = primaryAction;
    const btn = dom.overlay.querySelector('.btn-primary');
    if (btn) {
      try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
    }
    dom.overlay.scrollTop = 0;
  }

  function hideOverlay() {
    dom.overlay.hidden = true;
    dom.overlay.innerHTML = '';
    overlayAction = null;
  }

  function diffOption(key, name, desc) {
    const on = difficulty === key;
    return '<button type="button" class="diff-option" role="radio" aria-checked="' + (on ? 'true' : 'false') + '" data-diff="' + key + '" tabindex="' + (on ? '0' : '-1') + '">' +
      '<strong>' + name + '</strong><span>' + desc + '</span></button>';
  }

  function applyDifficultyUI() {
    const cfg = diffCfg();
    if (dom.difficultyLabel) dom.difficultyLabel.textContent = cfg.label;
    if (dom.difficultyChip) dom.difficultyChip.className = 'difficulty-chip is-' + difficulty;
    const opts = document.querySelectorAll('[data-diff]');
    for (let i = 0; i < opts.length; i++) {
      const on = opts[i].getAttribute('data-diff') === difficulty;
      opts[i].setAttribute('aria-checked', on ? 'true' : 'false');
      opts[i].tabIndex = on ? 0 : -1;
    }
    updateEnemyCountUI();
  }

  function setDifficulty(key) {
    if (!DIFFICULTIES[key]) return false;
    const changed = difficulty !== key;
    difficulty = key;
    try { localStorage.setItem('tk-diff', key); } catch (e) { /* 忽略 */ }
    applyDifficultyUI();
    if (state === 'menu') {
      lives = diffCfg().lives;
      refreshMenuPreviewCounts();
      updateHUD();
    }
    return changed;
  }

  function cycleDifficulty(dir) {
    const i = DIFFICULTY_ORDER.indexOf(difficulty);
    const next = DIFFICULTY_ORDER[mod(i + dir, DIFFICULTY_ORDER.length)];
    return setDifficulty(next);
  }

  // 当前难度下，三关各自默认的敌军数量
  function defaultEnemyCountsForDiff() {
    return LEVELS.map(function (lv) {
      const v = lv.variants[difficulty] || lv.variants.normal;
      return v.comp.length;
    });
  }

  // 手工数量：沿用该难度兵种配比循环取前 n 辆；n 小于原编成时取前 n 辆
  function buildEnemyComp(baseComp, n) {
    const out = [];
    for (let i = 0; i < n; i++) out.push(baseComp[i % baseComp.length]);
    return out;
  }

  function currentCompFor(levelObj) {
    const variant = levelObj.variants[difficulty] || levelObj.variants.normal;
    return enemyCountOverride === null ? variant.comp.slice() : buildEnemyComp(variant.comp, enemyCountOverride);
  }

  // 首页预览：切换难度或敌军数量后，让 HUD 的“敌军剩余 / 击毁 / 兵力构成”同步刷新
  function refreshMenuPreviewCounts() {
    if (state !== 'menu' || !level) return;
    const comp = currentCompFor(level);
    spawnQueue = comp.slice();
    levelTotal = comp.length;
    killByType = { scout: 0, medium: 0, heavy: 0 };
    typeTotals = { scout: 0, medium: 0, heavy: 0 };
    for (let i = 0; i < comp.length; i++) typeTotals[comp[i]]++;
    updateHUD();
  }

  function updateEnemyCountUI(fromInput) {
    if (state !== 'menu' || !dom.overlay) return;
    const input = document.getElementById('enemyCountInput');
    const hint = document.getElementById('enemyCountHint');
    if (!input || !hint) return;
    const counts = defaultEnemyCountsForDiff();
    const auto = enemyCountOverride === null;
    if (auto) {
      if (!fromInput) input.value = String(counts[0]);
      input.classList.add('is-auto');
      hint.textContent = '自动 · ' + diffCfg().label + ' ' + counts.join(' / ') + ' 辆';
    } else {
      if (!fromInput) input.value = String(enemyCountOverride);
      input.classList.remove('is-auto');
      hint.textContent = '手动 · 每关 ' + enemyCountOverride + ' 辆';
    }
    const autoBtn = dom.overlay.querySelector('[data-enemy-auto]');
    if (autoBtn) autoBtn.setAttribute('aria-pressed', auto ? 'true' : 'false');
    const parsed = parseInt(input.value, 10);
    const cur = isNaN(parsed) ? (auto ? counts[0] : enemyCountOverride) : parsed;
    const minus = dom.overlay.querySelector('[data-enemy-step="-1"]');
    const plus = dom.overlay.querySelector('[data-enemy-step="1"]');
    if (minus) minus.disabled = cur <= ENEMY_COUNT_MIN;
    if (plus) plus.disabled = cur >= ENEMY_COUNT_MAX;
  }

  function setEnemyCountOverride(value, fromInput) {
    const prev = enemyCountOverride;
    if (value === null) {
      enemyCountOverride = null;
      try { localStorage.removeItem('tk-enemy-count'); } catch (e) { /* 忽略 */ }
    } else {
      enemyCountOverride = clamp(Math.round(value), ENEMY_COUNT_MIN, ENEMY_COUNT_MAX);
      try { localStorage.setItem('tk-enemy-count', String(enemyCountOverride)); } catch (e) { /* 忽略 */ }
    }
    updateEnemyCountUI(!!fromInput);
    if (state === 'menu') refreshMenuPreviewCounts();
    return prev !== enemyCountOverride;
  }

  function stepEnemyCount(delta) {
    const counts = defaultEnemyCountsForDiff();
    const base = enemyCountOverride === null ? counts[0] : enemyCountOverride;
    return setEnemyCountOverride(clamp(base + delta, ENEMY_COUNT_MIN, ENEMY_COUNT_MAX));
  }

  function commitEnemyInput() {
    const input = document.getElementById('enemyCountInput');
    if (!input) return;
    const raw = input.value.trim();
    if (raw === '') {
      setEnemyCountOverride(null);
      return;
    }
    const v = parseInt(raw, 10);
    if (isNaN(v)) {
      setEnemyCountOverride(null);
      return;
    }
    setEnemyCountOverride(clamp(v, ENEMY_COUNT_MIN, ENEMY_COUNT_MAX));
  }

  function renderMenuOverlay() {
    const counts = defaultEnemyCountsForDiff();
    const auto = enemyCountOverride === null;
    const shownCount = auto ? counts[0] : enemyCountOverride;
    showOverlay(
      '<article class="briefing">' +
        '<div class="briefing-top"><span class="doc-no">作战简报 · 第 01 号</span><span class="stamp">待命</span></div>' +
        '<h2 class="briefing-title">坦克大战</h2>' +
        '<p class="lead">敌军装甲正沿三处防线压来。选择难度与敌军数量后，驾驶坦克穿过断墙、河谷与灌木，将敌人全部击毁。</p>' +
        '<div class="difficulty" role="radiogroup" aria-label="选择难度">' +
          '<div class="difficulty-label"><span>选择难度</span><em>← → 切换 · 1 2 3 直选</em></div>' +
          '<div class="difficulty-options">' +
            diffOption('easy', '简单', '5 车组 · 敌少障少') +
            diffOption('normal', '中等', '3 车组 · 标准战场') +
            diffOption('hard', '困难', '2 车组 · 敌多障密') +
          '</div>' +
        '</div>' +
        '<div class="enemy-count-row">' +
          '<div class="enemy-count-info">' +
            '<span>敌军数量</span>' +
            '<em id="enemyCountHint">' + (auto ? '自动 · ' + diffCfg().label + ' ' + counts.join(' / ') + ' 辆' : '手动 · 每关 ' + enemyCountOverride + ' 辆') + '</em>' +
          '</div>' +
          '<div class="enemy-stepper">' +
            '<button type="button" class="step-btn" data-enemy-step="-1" aria-label="减少敌军数量" title="减少 1 辆">−</button>' +
            '<input class="enemy-input' + (auto ? ' is-auto' : '') + '" id="enemyCountInput" type="number" min="' + ENEMY_COUNT_MIN + '" max="' + ENEMY_COUNT_MAX + '" step="1" inputmode="numeric" autocomplete="off" aria-label="每关敌军坦克数量（' + ENEMY_COUNT_MIN + ' 到 ' + ENEMY_COUNT_MAX + ' 辆，输入后回车确认）" value="' + shownCount + '">' +
            '<button type="button" class="step-btn" data-enemy-step="1" aria-label="增加敌军数量" title="增加 1 辆">+</button>' +
            '<button type="button" class="auto-btn" data-enemy-auto="1" aria-pressed="' + (auto ? 'true' : 'false') + '" title="每种难度按预设自动决定敌军数量">自动</button>' +
          '</div>' +
        '</div>' +
        '<ul class="brief-list">' +
          '<li><span>移动</span><b>W A S D</b><em>驾驶车体</em></li>' +
          '<li><span>瞄准</span><b>方向键 ↑ ↓ ← →</b><em>步进可调 · Q / E 任意角</em></li>' +
          '<li><span>开火</span><b>Enter</b><em>发射炮弹</em></li>' +
        '</ul>' +
        '<div class="overlay-actions">' +
          '<button type="button" class="btn btn-primary" data-action="start">开始战斗</button>' +
          '<span class="key-hint">按 <kbd>Enter</kbd> 开始</span>' +
        '</div>' +
      '</article>',
      'start'
    );
    applyDifficultyUI();
  }

  function showPauseOverlay() {
    showOverlay(
      '<article class="briefing">' +
        '<div class="briefing-top"><span class="doc-no">作战简报 · ' + diffCfg().label + '难度 · 暂停</span><span class="stamp">已暂停</span></div>' +
        '<h2 class="briefing-title is-smaller">战斗暂停</h2>' +
        '<p class="lead">战场已冻结。检查装甲与炮口方位，准备好后继续推进。</p>' +
        statsBlock([
          ['当前战功', pad(score, 6)],
          ['本关击毁', levelKills + ' / ' + levelTotal, 'is-accent'],
          ['剩余车组', '×' + lives]
        ]) +
        '<div class="overlay-actions">' +
          '<button type="button" class="btn btn-primary" data-action="resume">继续战斗</button>' +
          '<button type="button" class="btn btn-secondary" data-action="restart">重新开始</button>' +
          '<span class="key-hint">按 <kbd>P</kbd> 或 <kbd>Enter</kbd> 继续</span>' +
        '</div>' +
      '</article>',
      'resume'
    );
  }

  function showStageClearOverlay() {
    const nextName = LEVELS[levelIndex + 1] ? LEVELS[levelIndex + 1].name : '';
    showOverlay(
      '<article class="briefing">' +
        '<div class="briefing-top"><span class="doc-no">作战简报 · 第 ' + pad(levelIndex + 1, 2) + ' 号 · ' + diffCfg().label + '</span><span class="stamp is-win">防线突破</span></div>' +
        '<h2 class="briefing-title is-smaller">' + level.name + ' 已攻克</h2>' +
        '<p class="lead">敌军装甲已被全数击毁，本段防线恢复平静。下一处目标：<b>' + nextName + '</b>，补充弹药后继续推进。</p>' +
        statsBlock([
          ['本关击毁', levelTotal + ' 辆'],
          ['通关奖励', '+' + lastBonus, 'is-accent'],
          ['当前战功', pad(score, 6)]
        ]) +
        '<div class="overlay-actions">' +
          '<button type="button" class="btn btn-primary" data-action="next">进入下一关</button>' +
          '<span class="key-hint">按 <kbd>Enter</kbd> 继续</span>' +
        '</div>' +
      '</article>',
      'next'
    );
  }

  function showVictoryOverlay() {
    showOverlay(
      '<article class="briefing">' +
        '<div class="briefing-top"><span class="doc-no">作战简报 · ' + diffCfg().label + '难度 · 终</span><span class="stamp is-win">战役胜利</span></div>' +
        '<h2 class="briefing-title is-smaller">全线告捷</h2>' +
        '<p class="lead">三处防线全部收复，敌军装甲部队已被彻底击溃。履带碾过的尘土尚未落定，荣誉属于每一位车组成员。</p>' +
        statsBlock([
          ['战役总战功', pad(score, 6), 'is-accent'],
          ['击毁敌军', campaignKills + ' 辆'],
          ['剩余车组', '×' + lives]
        ]) +
        '<div class="overlay-actions">' +
          '<button type="button" class="btn btn-primary" data-action="start">再战一场</button>' +
          '<button type="button" class="btn btn-secondary" data-action="menu">更换难度</button>' +
          '<span class="key-hint">按 <kbd>Enter</kbd> 重新开始</span>' +
        '</div>' +
      '</article>',
      'start'
    );
  }

  function showGameOverOverlay() {
    showOverlay(
      '<article class="briefing">' +
        '<div class="briefing-top"><span class="doc-no">作战简报 · ' + diffCfg().label + '难度 · 终</span><span class="stamp is-danger">作战失败</span></div>' +
        '<h2 class="briefing-title is-smaller">坦克被击毁</h2>' +
        '<p class="lead">最后一批车组倒在了阵地上。敌军火力凶猛，重整旗鼓，再战一次，或返回首页更换难度。</p>' +
        statsBlock([
          ['本次战功', pad(score, 6)],
          ['击毁敌军', campaignKills + ' 辆'],
          ['抵达关卡', (levelIndex + 1) + ' / ' + LEVELS.length]
        ]) +
        '<div class="overlay-actions">' +
          '<button type="button" class="btn btn-primary" data-action="start">再战一次</button>' +
          '<button type="button" class="btn btn-secondary" data-action="menu">返回首页</button>' +
          '<span class="key-hint">按 <kbd>Enter</kbd> 重新开始</span>' +
        '</div>' +
      '</article>',
      'start'
    );
  }

  function doAction(action) {
    if (action === 'start' || action === 'restart') startGame();
    else if (action === 'resume') resumeGame();
    else if (action === 'next') nextLevel();
    else if (action === 'menu') goMenu();
  }

  function flashVignette() {
    const v = dom.hitVignette;
    v.classList.remove('flash');
    void v.offsetWidth;
    v.classList.add('flash');
  }

  /* ========================================================================
     16. 输入
     ======================================================================== */

  function setKeyVisual(code, down) {
    const list = keyVisuals[code];
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i].classList.toggle('is-down', !!down);
  }

  function clearKeys() {
    keys.clear();
    for (const code in keyVisuals) {
      if (Object.prototype.hasOwnProperty.call(keyVisuals, code)) setKeyVisual(code, false);
    }
  }

  function onKeyDown(e) {
    const code = e.code;
    // 焦点在按钮或链接上时，Enter / Space 交给浏览器原生激活，避免被全局确认 / 开火逻辑截获
    if (e.target && e.target.closest && e.target.closest('button, a[href]') && (code === 'Enter' || code === 'Space')) return;
    // 焦点在“炮口步进”下拉框时，把键盘操作交给原生 select
    if (e.target && e.target.id === 'turnStepSelect') return;
    const inEnemyInput = !!(e.target && e.target.id === 'enemyCountInput');
    if (inEnemyInput) {
      if (code === 'Enter') {
        e.preventDefault();
        commitEnemyInput();
        // 继续走下方浮层的 Enter 确认逻辑：确认数量后直接开始战斗
      } else if (code === 'Escape') {
        e.target.blur();
        return;
      } else {
        // 数字、方向键、退格等交给输入框原生处理，避免触发难度热键
        return;
      }
    }
    if (!inEnemyInput && (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Enter')) {
      e.preventDefault();
    }
    if (code === 'KeyM') {
      if (!e.repeat) {
        Sfx.toggleMute();
        syncMuteUI();
      }
      return;
    }
    if (e.repeat) return;

    // 首页：数字键 1 / 2 / 3 直选难度，方向键循环切换
    if (state === 'menu' && overlayAction === 'start') {
      if (code === 'Digit1' || code === 'Numpad1') {
        Sfx.unlock();
        if (setDifficulty('easy')) Sfx.ui();
        return;
      }
      if (code === 'Digit2' || code === 'Numpad2') {
        Sfx.unlock();
        if (setDifficulty('normal')) Sfx.ui();
        return;
      }
      if (code === 'Digit3' || code === 'Numpad3') {
        Sfx.unlock();
        if (setDifficulty('hard')) Sfx.ui();
        return;
      }
      if (code === 'ArrowLeft' || code === 'ArrowUp') {
        Sfx.unlock();
        if (cycleDifficulty(-1)) Sfx.ui();
        return;
      }
      if (code === 'ArrowRight' || code === 'ArrowDown') {
        Sfx.unlock();
        if (cycleDifficulty(1)) Sfx.ui();
        return;
      }
    }

    // 浮层开启时，Enter 作为确认键
    if (code === 'Enter' && overlayAction) {
      Sfx.unlock();
      const action = overlayAction;
      doAction(action);
      fireLocked = true;
      return;
    }

    if (code === 'KeyP' || code === 'Escape') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
      return;
    }

    if (code === 'Enter' && state !== 'playing') return;

    if (code === 'Enter' && state === 'playing' && player && player.alive && !fireLocked) {
      Sfx.unlock();
      if (player.reload > 0.04) Sfx.empty();
    }

    keys.add(code);
    setKeyVisual(code, true);

    // 炮塔步进旋转：每次按键精确转动一个步进角度（10°–45°），← / ↑ 逆时针，→ / ↓ 顺时针（长按不重复旋转）
    if ((code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') &&
        state === 'playing' && player && player.alive) {
      const dir = (code === 'ArrowLeft' || code === 'ArrowUp') ? -1 : 1;
      player.aimTarget = normAngle(player.aimTarget + dir * (turnStepDeg * Math.PI / 180));
      player.turretAngle = player.aimTarget;
    }
  }

  function onKeyUp(e) {
    const code = e.code;
    keys.delete(code);
    setKeyVisual(code, false);
    if (code === 'Enter') fireLocked = false;
  }

  /* ========================================================================
     17. 画布尺寸与启动
     ======================================================================== */

  function resizeCanvas() {
    const rect = dom.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.max(320, Math.round(rect.width * dpr));
    const h = Math.max(200, Math.round(rect.height * dpr));
    if (dom.canvas.width !== w || dom.canvas.height !== h) {
      dom.canvas.width = w;
      dom.canvas.height = h;
    }
  }

  let lastTs = 0;

  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.05) dt = 0.05;
    animTime += dt;

    if (state === 'playing') {
      update(dt);
    } else if (state === 'stageclear' || state === 'victory' || state === 'gameover') {
      updateAmbient(dt);
    }
    render();
    requestAnimationFrame(frame);
  }

  function boot() {
    // 键帽高亮映射
    const caps = document.querySelectorAll('kbd[data-code]');
    for (let i = 0; i < caps.length; i++) {
      const code = caps[i].getAttribute('data-code');
      if (!keyVisuals[code]) keyVisuals[code] = [];
      keyVisuals[code].push(caps[i]);
    }

    initSprites();
    syncMuteUI();
    let storedDiff = null;
    let storedCount = NaN;
    let storedStep = NaN;
    let storedTheme = null;
    try {
      storedDiff = localStorage.getItem('tk-diff');
      storedCount = parseInt(localStorage.getItem('tk-enemy-count'), 10);
      storedStep = parseInt(localStorage.getItem('tk-turn-step'), 10);
      storedTheme = localStorage.getItem(THEME_KEY);
    } catch (e) { /* 忽略 */ }
    applyTheme(storedTheme, false);
    if (storedDiff && DIFFICULTIES[storedDiff]) difficulty = storedDiff;
    enemyCountOverride = (!isNaN(storedCount) && storedCount >= ENEMY_COUNT_MIN && storedCount <= ENEMY_COUNT_MAX) ? storedCount : null;
    setTurnStep(isNaN(storedStep) ? TURN_STEP_DEFAULT : storedStep, false);
    lives = diffCfg().lives;
    applyDifficultyUI();
    loadLevel(0);
    state = 'menu';
    renderMenuOverlay();
    updateHUD();

    resizeCanvas();
    if (window.ResizeObserver) {
      new ResizeObserver(resizeCanvas).observe(dom.canvas);
    }
    window.addEventListener('resize', resizeCanvas);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', () => {
      if (state === 'playing') pauseGame();
      else clearKeys();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && state === 'playing') pauseGame();
    });

    dom.overlay.addEventListener('input', (ev) => {
      const target = ev.target;
      if (!target || target.id !== 'enemyCountInput') return;
      const raw = String(target.value).trim();
      if (raw === '') return;
      const v = parseInt(raw, 10);
      if (!isNaN(v) && v >= ENEMY_COUNT_MIN && v <= ENEMY_COUNT_MAX) setEnemyCountOverride(v, true);
    });

    dom.overlay.addEventListener('change', (ev) => {
      const target = ev.target;
      if (!target || target.id !== 'enemyCountInput') return;
      commitEnemyInput();
    });

    dom.overlay.addEventListener('click', (ev) => {
      const stepBtn = ev.target.closest ? ev.target.closest('[data-enemy-step]') : null;
      if (stepBtn) {
        if (stepBtn.disabled) return;
        Sfx.unlock();
        if (stepEnemyCount(parseInt(stepBtn.getAttribute('data-enemy-step'), 10))) Sfx.ui();
        return;
      }
      const autoBtn = ev.target.closest ? ev.target.closest('[data-enemy-auto]') : null;
      if (autoBtn) {
        Sfx.unlock();
        if (setEnemyCountOverride(null)) Sfx.ui();
        return;
      }
      const diffBtn = ev.target.closest ? ev.target.closest('[data-diff]') : null;
      if (diffBtn) {
        Sfx.unlock();
        if (setDifficulty(diffBtn.getAttribute('data-diff'))) Sfx.ui();
        fireLocked = false;
        return;
      }
      const btn = ev.target.closest ? ev.target.closest('[data-action]') : null;
      if (!btn) return;
      const action = btn.getAttribute('data-action');
      try { btn.blur(); } catch (e) { /* 忽略 */ }
      Sfx.unlock();
      doAction(action);
      fireLocked = false;
    });

    dom.soundBtn.addEventListener('click', () => {
      Sfx.toggleMute();
      syncMuteUI();
      dom.soundBtn.blur();
    });

    dom.themeBtn.addEventListener('click', (ev) => {
      Sfx.unlock();
      Sfx.ui();
      toggleTheme();
      // 仅鼠标 / 触摸点击后移除焦点；键盘激活保留焦点，方便继续操作
      if (ev.detail > 0) dom.themeBtn.blur();
    });

    dom.turnStepSelect.addEventListener('change', (ev) => {
      Sfx.unlock();
      if (setTurnStep(ev.target.value)) Sfx.ui();
      try { ev.target.blur(); } catch (e) { /* 忽略 */ }
    });

    dom.clearDataBtn.addEventListener('click', () => {
      try { dom.clearDataBtn.blur(); } catch (e) { /* 忽略 */ }
      clearAllHistory();
    });

    dom.pauseBtn.addEventListener('click', () => {
      dom.pauseBtn.blur();
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
    });

    dom.canvas.addEventListener('pointerdown', () => {
      Sfx.unlock();
      dom.canvas.focus({ preventScroll: true });
    });

    requestAnimationFrame(frame);
  }

  /* ========================================================================
     18. 调试接口（自动化测试用）
     ======================================================================== */

  window.__tankDebug = {
    snapshot() {
      let bricks = 0, steel = 0, bushes = 0, water = 0;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const t = grid[r][c];
          if (!t) continue;
          if (t.type === 'brick') bricks++;
          else if (t.type === 'steel') steel++;
          else if (t.type === 'bush') bushes++;
          else if (t.type === 'water') water++;
        }
      }
      return {
        state: state,
        difficulty: difficulty,
        turnStepDeg: turnStepDeg,
        enemyCountOverride: enemyCountOverride,
        levelIndex: levelIndex,
        levelName: level ? level.name : '',
        livesMax: diffCfg().lives,
        score: score,
        lives: lives,
        overlayAction: overlayAction,
        overlayHidden: dom.overlay.hidden,
        levelKills: levelKills,
        levelTotal: levelTotal,
        spawnQueue: spawnQueue.slice(),
        player: player ? {
          x: player.x, y: player.y, hp: player.hp, alive: player.alive,
          hullAngle: player.hullAngle, turretAngle: player.turretAngle, aimTarget: player.aimTarget,
          reload: player.reload, reloadMax: player.reloadMax, invuln: player.invuln, radius: player.radius
        } : null,
        enemies: enemies.filter((e) => e.alive).map((e) => ({
          kind: e.kind, x: e.x, y: e.y, hp: e.hp, maxHp: e.maxHp, spawnT: e.spawnT,
          hullAngle: e.hullAngle, turretAngle: e.turretAngle, radius: e.radius, reload: e.reload,
          reloadMax: e.spec.reload, damage: e.damage, speed: e.spec.speed, bulletSpeed: e.bulletSpeed
        })),
        bullets: bullets.filter((b) => !b.dead).map((b) => ({ owner: b.owner, x: b.x, y: b.y, vx: b.vx, vy: b.vy, damage: b.damage })),
        tileCounts: { bricks: bricks, steel: steel, bushes: bushes, water: water },
        particles: particles.length,
        keys: Array.from(keys),
        fireLocked: fireLocked,
        audio: Sfx.debug()
      };
    },
    setPlayer(x, y, turretAngle, hullAngle) {
      if (!player) return;
      if (typeof x === 'number') player.x = x;
      if (typeof y === 'number') player.y = y;
      if (typeof turretAngle === 'number') { player.turretAngle = turretAngle; player.aimTarget = turretAngle; }
      if (typeof hullAngle === 'number') player.hullAngle = hullAngle;
      player.invuln = 0;
      flowTimer = 0;
    },
    spawnEnemyAt(kind, x, y, angle) {
      const e = spawnEnemy(kind, { x: x, y: y, angle: angle === undefined ? Math.PI / 2 : angle });
      e.spawnT = 0.001;
      return enemies.length;
    },
    populate(count) { spawnQueue = new Array(count).fill('scout'); },
    invincible() { if (player) player.invuln = 9999; },
    spawnPoints() { return level.spawns.map((sp) => ({ x: sp.x, y: sp.y, angle: sp.angle })); },
    simulate(seconds) {
      const steps = Math.max(1, Math.round(seconds * 60));
      for (let i = 0; i < steps && state === 'playing'; i++) update(1 / 60);
    },
    auditTankOverlap(seconds) {
      const steps = Math.max(1, Math.round(seconds * 60));
      let maxEnemy = -Infinity, maxPlayer = -Infinity, violations = 0, worst = null;
      function measure() {
        const list = enemies.filter((e) => e.alive && e.spawnT <= 0);
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            const a = list[i], b = list[j];
            const d = Math.hypot(a.x - b.x, a.y - b.y);
            const ov = a.radius + b.radius - d;
            if (ov > maxEnemy) {
              maxEnemy = ov;
              worst = { pair: [a.kind, b.kind], a: [Math.round(a.x), Math.round(a.y)], b: [Math.round(b.x), Math.round(b.y)] };
            }
            if (ov > 1) violations++;
          }
        }
        if (player && player.alive) {
          for (let i = 0; i < list.length; i++) {
            const e = list[i];
            const d = Math.hypot(e.x - player.x, e.y - player.y);
            const ov = e.radius + player.radius - d;
            if (ov > maxPlayer) maxPlayer = ov;
            if (ov > 1) violations++;
          }
        }
      }
      for (let i = 0; i < steps && state === 'playing'; i++) {
        update(1 / 60);
        measure();
      }
      measure();
      return {
        maxOverlapEnemy: maxEnemy === -Infinity ? null : +maxEnemy.toFixed(2),
        maxOverlapPlayer: maxPlayer === -Infinity ? null : +maxPlayer.toFixed(2),
        violations: violations,
        worst: worst,
        enemies: enemies.filter((e) => e.alive).map((e) => ({ kind: e.kind, x: Math.round(e.x), y: Math.round(e.y) }))
      };
    },
    arena() { debugHoldSpawns = true; spawnQueue = ['heavy']; enemies = []; bullets = []; particles = []; },
    releaseSpawns() { debugHoldSpawns = false; },
    clearAll() { debugHoldSpawns = false; spawnQueue = []; enemies = []; },
    hurtPlayer(amount) {
      if (!player || !player.alive) return;
      player.invuln = 0;
      player.hp -= amount;
      if (player.hp <= 0) { player.hp = 0; destroyPlayer(); }
    },
    hurtEnemy(index, amount) {
      const list = enemies.filter((e) => e.alive && e.spawnT <= 0);
      const e = list[index || 0];
      if (!e) return;
      e.hp -= amount;
      if (e.hp <= 0) { e.hp = 0; killEnemy(e); }
    }
  };

  boot();
})();
