// 找一找音效：Web Audio 实时合成，不用音频文件。
// 和真实录音一样分三层：起音（碰上那一下的咔哒）+ 主体（材质共振或摩擦噪声）+ 尾音（房间混响）。
// - 碰撞用模态合成：一小段噪声敲进几个按材质频率比排开的窄带共振（带通滤波器），每次频率都有一点漂移
// - 抽屉滑轨、布料、纸用白噪声过滤波器，音量按"粘一下、滑一下"随机抖动
// - 合页吱呀是一串间隔、轻重都不规则的摩擦脉冲，过几个随开门角度滑动的共振峰
// 每次播放音高、音量、时间都随机偏一点，连点同一个东西不会一模一样。
// 声音按物体在画面里的位置左右声像、按距离调音量；卧室混响短，卫生间瓷砖多，混响长而亮。

const rand = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

// 材质的模态：基频 f；modes 是 [频率比, 衰减时间常数(秒), 振幅]；click 是 [时长, 中心频率, 音量]；thump 是低频闷响的音量
const MATS = {
  wood: { f: 320, modes: [[0.5, 0.05, 0.7], [1, 0.04, 1], [2.43, 0.025, 0.55], [3.86, 0.016, 0.35], [6.1, 0.01, 0.2]], click: [0.002, 1200, 0.5], thump: 0.45 },
  woodheavy: { f: 150, modes: [[1, 0.035, 1], [2.2, 0.02, 0.6], [3.5, 0.012, 0.4], [5.6, 0.008, 0.25]], click: [0.01, 1600, 0.6], thump: 0.8 },
  plastic: { f: 700, modes: [[1, 0.012, 1], [1.8, 0.01, 0.6], [2.9, 0.007, 0.4], [4.4, 0.005, 0.25]], click: [0.004, 4000, 0.6], thump: 0.1 },
  ceramic: { f: 1700, modes: [[1, 0.09, 1], [2.32, 0.06, 0.6], [4.25, 0.035, 0.4], [6.6, 0.02, 0.25]], click: [0.003, 6000, 0.5], thump: 0.15 },
  glass: { f: 2600, modes: [[1, 0.18, 1], [2.76, 0.11, 0.5], [5.4, 0.06, 0.3], [8.9, 0.03, 0.2]], click: [0.002, 7000, 0.4], thump: 0 },
  metal: { f: 1050, modes: [[1, 0.25, 1], [1.52, 0.2, 0.7], [2.98, 0.12, 0.5], [4.17, 0.09, 0.35], [5.9, 0.05, 0.2]], click: [0.003, 5000, 0.4], thump: 0 },
  rubber: { f: 160, modes: [[1, 0.03, 1], [2.1, 0.015, 0.3]], click: [0.006, 800, 0.3], thump: 0.6 },
  box: { f: 210, modes: [[1, 0.018, 1], [1.6, 0.012, 0.6], [2.7, 0.008, 0.3]], click: [0.01, 1200, 0.7], thump: 0.5 },
  tile: { f: 900, modes: [[1, 0.03, 1], [2.6, 0.02, 0.5], [4.8, 0.012, 0.3]], click: [0.004, 5000, 0.6], thump: 0.3 },
  // 小金属件：窗帘环、锁舌、硬币、拉链头，响得脆、收得快
  tiny: { f: 2800, modes: [[1, 0.03, 1], [1.6, 0.02, 0.6], [2.7, 0.012, 0.4], [4.1, 0.008, 0.2]], click: [0.002, 6000, 0.5], thump: 0 },
  floor: { f: 120, modes: [[1, 0.03, 1], [2.3, 0.018, 0.5], [3.9, 0.01, 0.3]], click: [0.006, 1800, 0.4], thump: 0.7 },
};
// 各个声音的音量校正：合成出来的峰值差很多，按实测峰值拉到差不多响。流水、吹风机这类持续噪声压低一点
const LEVEL = {
  drawer: 1.29, door: 0.83, mirrordoor: 3.31, lid: 1.54, wicker: 11.74, toiletlid: 3.1, curtain: 1.25, showercurtain: 1.99, duvet: 3.15, pillow: 5.54, squeak: 3.01, plush: 3.17, coins: 6.16, crayons: 6.7, marbles: 1.89, snowglobe: 7.41, switch: 10.13, faucet: 4.64, flush: 1.1, alarm: 0.59, scale: 5.41, spray: 1.78, pump: 6.92, hairdryer: 1.06, musicbox: 2.53, zip: 3.59, frame: 13.83, paperflap: 2.81, binlid: 1.68, beanbag: 4.33, doorknob: 1.29, paperroll: 4.74, knock: 1, roll: 5.7, found: 1, win: 0.9,
};
const MAT_LEVEL = {
  take: { terry: 2.84, cloth: 2.66, paper: 4.45, box: 11, wood: 14, plastic: 14, ceramic: 12.2, glass: 17, metal: 14, rubber: 14 },
  land: { terry: 13.38, cloth: 12.14, paper: 8.57, wood: 9.19, plastic: 9.7, ceramic: 3.5, glass: 2.74, metal: 1.35, rubber: 22.44, box: 15.59 },
};
// 软材质整体低通：布 2.5kHz、毛巾 1.5kHz、被子 1.2kHz
const SOFT_LP = { cloth: 2500, terry: 1500, duvet: 1200, pillow: 1500, plush: 1800, beanbag: 2200 };
// 软的东西没有共振，只有闷响和摩擦
const SOFT = new Set(['cloth', 'paper']);

// 房间：混响长度、混响亮度、湿声比例、地面材质
const ROOMS = {
  bedroom: { rt: 0.6, bright: 0.35, wet: 0.22, floor: 'floor' },
  bathroom: { rt: 1.4, bright: 0.8, wet: 0.4, floor: 'tile' },
};

function makeNoise(ctx) {
  const n = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// 混响的脉冲响应：几次早期反射 + 指数衰减的噪声，越往后高频衰减越多（墙面吸收高频）
function makeIR(ctx, rt, bright) {
  const sr = ctx.sampleRate;
  const n = Math.floor(sr * rt);
  const buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const k = Math.min(0.97, (1 - bright) * 0.5 + (t / rt) * 0.6);
      lp += (1 - k) * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.exp((-6.9 * t) / rt) * (t < 0.004 ? t / 0.004 : 1);
    }
    for (let r = 0; r < 6; r++) {
      const i = Math.floor(sr * rand(0.004, 0.028));
      d[i] += (Math.random() < 0.5 ? -1 : 1) * rand(0.25, 0.6);
    }
  }
  return buf;
}

function engine(ctx, dest) {
  const noise = makeNoise(ctx);
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  comp.connect(dest);
  const dry = ctx.createGain();
  dry.connect(comp);
  const verb = ctx.createConvolver();
  const wet = ctx.createGain();
  // 12ms 预延迟：起音先到，房间的回声稍后，干湿分得开
  const pre = ctx.createDelay(0.05);
  pre.delayTime.value = 0.012;
  pre.connect(verb);
  verb.connect(wet);
  wet.connect(comp);
  let roomCfg = ROOMS.bedroom;

  function setRoom(key) {
    roomCfg = ROOMS[key] || ROOMS.bedroom;
    verb.buffer = makeIR(ctx, roomCfg.rt, roomCfg.bright);
    wet.gain.value = roomCfg.wet;
  }

  // 一次播放的出口：音量、左右声像，接到干声和混响
  function voice(pan = 0, gain = 1, lp = 0) {
    const g = ctx.createGain();
    g.gain.value = gain;
    let out = g;
    if (lp) {
      // 软材质整体再压一道低通（两级，24dB/oct）
      const a = filter('lowpass', lp, 0.6);
      const b = filter('lowpass', lp * 1.4, 0.6);
      g.connect(a);
      a.connect(b);
      out = b;
    }
    if (ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out.connect(p);
      out = p;
    }
    out.connect(dry);
    out.connect(pre);
    return g;
  }

  function noiseSrc(t, dur) {
    const s = ctx.createBufferSource();
    s.buffer = noise;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
    return s;
  }
  function filter(type, f, q = 0.7) {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.frequency.value = f;
    b.Q.value = q;
    return b;
  }
  function curve(param, t, dur, fn, n = 48) {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = fn(i / (n - 1));
    param.setValueCurveAtTime(a, t, dur);
  }
  // 包络：perc 敲击（马上到顶再衰减）、swell 先涨后落、hold 持续后收尾
  const ENV = {
    perc: (x) => (x < 0.02 ? x / 0.02 : Math.exp(-(x - 0.02) * 6)),
    swell: (x) => Math.sin(Math.PI * Math.min(1, x)) ** 1.5,
    hold: (x) => Math.min(1, x / 0.08) * Math.min(1, (1 - x) / 0.25),
  };

  // 滤波噪声。rough 是"粘—滑"抖动的强度：0 平滑，1 一顿一顿
  function hiss(out, t, { dur, type = 'bandpass', f = 1000, f2, q = 0.8, gain = 0.2, env = 'perc', rough = 0 }) {
    const s = noiseSrc(t, dur);
    const b = filter(type, f, q);
    if (f2) {
      b.frequency.setValueAtTime(f, t);
      b.frequency.exponentialRampToValueAtTime(f2, t + dur);
    }
    const g = ctx.createGain();
    g.gain.value = 0;
    const shape = ENV[env];
    let jitter = 1;
    const n = Math.max(8, Math.floor(dur * 120));
    curve(
      g.gain,
      t,
      dur,
      (x) => {
        if (rough && Math.random() < 0.35) jitter = 1 - rough * Math.random();
        return gain * shape(x) * jitter;
      },
      n,
    );
    // 包络放在滤波器前面：音量的起落本身也被滤掉高频，不会漏出宽带的"咔"
    s.connect(g);
    g.connect(b);
    b.connect(out);
  }

  // 敲一下：一小段噪声敲进材质的几个共振峰 + 起音噪声 + 低频闷响
  // 共振峰用带通滤波器，Q 由衰减时间算出来（Q = π·f·τ），所以每次敲出来的音色都略有不同，不是干净的正弦
  const EXCITE = 0.004;
  function strike(out, t, mat, { gain = 0.5, pitch = 1, damp = 1, maxF = 15000 } = {}) {
    const m = MATS[mat];
    if (!m) return;
    const f0 = m.f * pitch * rand(0.94, 1.06);
    const src = noiseSrc(t, EXCITE + 0.01);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 0.0005);
    env.gain.setTargetAtTime(0, t + 0.0005, EXCITE / 3);
    src.connect(env);
    let longest = 0;
    for (const [r, tau, a] of m.modes) {
      const f = f0 * r * rand(0.985, 1.015);
      if (f > maxF) continue;
      const td = tau * damp;
      longest = Math.max(longest, td);
      // Q 封顶 60：再高就成了音叉一样干净的长音
      const b = filter('bandpass', f, Math.min(60, Math.max(2, Math.PI * f * td)));
      // 频率在衰减过程中漂移 ±0.3%
      b.frequency.setValueAtTime(f, t);
      b.frequency.linearRampToValueAtTime(f * rand(0.997, 1.003), t + td * 4);
      const g = ctx.createGain();
      g.gain.value = gain * a * rand(0.7, 1.1) * 3.2 * Math.min(40, td / EXCITE);
      env.connect(b);
      b.connect(g);
      g.connect(out);
    }
    const [cd, cf, cg] = m.click;
    hiss(out, t, { dur: cd, f: cf * pitch, q: 0.9, gain: gain * cg });
    if (m.thump) hiss(out, t, { dur: 0.07, type: 'lowpass', f: 180 * Math.sqrt(pitch), q: 0.5, gain: gain * m.thump * 0.8 });
    return longest;
  }

  // 纸、塑料袋、藤编的噼啪声：很多几毫秒长的噪声颗粒
  function crackle(out, t, dur, { rate = 90, f = 3000, gain = 0.15, q = 1 } = {}) {
    const n = Math.max(2, Math.round(rate * dur));
    for (let i = 0; i < n; i++) {
      const at = t + Math.random() * dur;
      const k = Math.random();
      hiss(out, at, { dur: rand(0.002, 0.007), f: f * rand(0.6, 1.7), q, gain: gain * k * k });
    }
  }

  // 布料摩擦：不是一整块噪声，而是一颗颗 5–20ms 的摩擦颗粒，带通限制在 300Hz–4kHz，密度随手势先快后慢
  function rub(out, t, dur, { rate = 55, f0 = 600, f1 = 3000, gain = 0.12, q = 1.2 } = {}) {
    let at = t;
    while (at < t + dur) {
      const x = (at - t) / dur;
      const d = rand(0.005, 0.02);
      hiss(out, at, { dur: d, f: rand(f0, f1), q, gain: gain * ENV.swell(x) * rand(0.4, 1), env: 'swell' });
      at += 1 / (rate * (0.4 + 1.2 * ENV.swell(x))) * rand(0.5, 1.5);
    }
  }

  // 合页吱呀：一串摩擦脉冲，间隔抖 ±25%、轻重抖 ±40%，过三个 Q 不高的共振峰，共振峰随开门角度滑 ±15%
  function creak(out, t, dur, { f0 = 26, f1 = 60, gain = 0.1, res = [540, 1250, 2350] } = {}) {
    const bus = ctx.createGain();
    bus.gain.value = gain * 6;
    const slide = rand(-0.15, 0.15);
    for (const f of res) {
      const b = filter('bandpass', f * rand(0.9, 1.1), rand(6, 8));
      b.frequency.setValueAtTime(b.frequency.value, t);
      b.frequency.linearRampToValueAtTime(b.frequency.value * (1 + slide), t + dur);
      bus.connect(b);
      b.connect(out);
    }
    const a = rand(0, 6);
    let at = t;
    while (at < t + dur) {
      const x = (at - t) / dur;
      const rate = f0 + (f1 - f0) * x + Math.sin(x * 9 + a) * (f1 - f0) * 0.25;
      const amp = ENV.swell(x) * rand(0.6, 1.4);
      const s0 = noiseSrc(at, 0.004);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(amp, at + 0.0004);
      g.gain.setTargetAtTime(0, at + 0.0004, 0.0012);
      s0.connect(g);
      g.connect(bus);
      at += (1 / Math.max(8, rate)) * rand(0.75, 1.25);
    }
  }

  // 一个音符：音叉 / 钢琴般的正弦，带一点泛音
  function note(out, t, f, { gain = 0.15, tau = 0.3, partials = [[1, 1], [2.76, 0.25], [5.4, 0.1]] } = {}) {
    for (const [r, a] of partials) {
      const o = ctx.createOscillator();
      o.frequency.value = f * r;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(gain * a, t + 0.003);
      g.gain.setTargetAtTime(0, t + 0.003, tau / r ** 0.5);
      o.connect(g);
      g.connect(out);
      o.start(t);
      o.stop(t + tau * 8);
    }
  }

  // 水泡：一下往上滑的正弦，水滴、流水、冲马桶都用它
  function bubble(out, t, f, gain = 0.05, tau = 0.02) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(f * rand(1.4, 2), t + tau * 2.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.002);
    g.gain.setTargetAtTime(0, t + 0.002, tau);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + tau * 8);
  }

  // 摇一摇：容器里的小东西互相碰
  function shake(out, t, inner, body, { shakes = 2, hits = 6, gain = 0.12 } = {}) {
    for (let s = 0; s < shakes; s++) {
      const t0 = t + s * rand(0.16, 0.22);
      for (let i = 0; i < hits; i++) strike(out, t0 + Math.random() * 0.09, inner.mat, { gain: gain * rand(0.4, 1), pitch: inner.pitch * rand(0.8, 1.3), damp: inner.damp ?? 1 });
      strike(out, t0 + 0.01, body.mat, { gain: gain * 0.6, pitch: body.pitch, damp: 0.6 });
    }
  }

  const floorMat = () => roomCfg.floor;
  // 同一种材质，东西越小音越高：音高 ∝ (参考尺寸 / 包围球半径)^0.5，限制在 0.5–2 倍
  const REF = { wood: 0.04, plastic: 0.05, ceramic: 0.05, glass: 0.05, metal: 0.05, rubber: 0.05, box: 0.2, paper: 0.12, cloth: 0.2 };
  const sizePitch = (mat, size) => (size ? Math.min(2, Math.max(0.5, Math.sqrt((REF[mat] || 0.05) / size))) : 1);

  // 每个声音：(out, t, o) → 写到 out。o.open 区分开和关，o.mat 是材质
  const S = {
    drawer(out, t, { open }) {
      const [a, b] = open ? [360, 520] : [520, 340];
      // 木滑轨：80–250Hz 的"咕噜"为主，中频摩擦压低，滑的过程中卡几下
      hiss(out, t, { dur: 0.34, f: rand(140, 180), q: 1.2, gain: 0.35, env: 'swell', rough: 0.7 });
      hiss(out, t, { dur: 0.34, f: a * rand(0.9, 1.1), f2: b, q: 1.3, gain: 0.08, env: 'swell', rough: 0.55 });
      hiss(out, t, { dur: 0.34, type: 'lowpass', f: 110, gain: 0.25, env: 'swell' });
      for (let i = 0; i < 4; i++) strike(out, t + rand(0.03, 0.3), 'woodheavy', { gain: 0.05, pitch: rand(1.2, 1.8) });
      if (open) {
        strike(out, t + 0.33, 'woodheavy', { gain: 0.45, pitch: 1.3 });
        crackle(out, t + 0.3, 0.12, { rate: 120, f: 2500, gain: 0.05 });
        for (let i = 0; i < 3; i++) strike(out, t + rand(0.33, 0.42), pickOne(['plastic', 'wood']), { gain: 0.04, pitch: rand(1.5, 2.5) });
      } else {
        strike(out, t + 0.34, 'woodheavy', { gain: 0.6 });
        strike(out, t + rand(0.36, 0.4), 'wood', { gain: 0.06, pitch: 2 });
      }
    },
    door(out, t, { open }) {
      if (open) {
        strike(out, t, 'tiny', { gain: 0.2, pitch: 0.85 });
        hiss(out, t, { dur: 0.004, type: 'highpass', f: 4000, gain: 0.2 });
        creak(out, t + 0.04, rand(0.28, 0.38), { gain: 0.3, f0: rand(50, 80), f1: rand(100, 160) });
        hiss(out, t + 0.05, { dur: 0.3, type: 'lowpass', f: 300, gain: 0.08, env: 'swell' });
      } else {
        creak(out, t, rand(0.2, 0.28), { gain: 0.06, f0: rand(110, 150), f1: rand(50, 70) });
        hiss(out, t, { dur: 0.32, type: 'lowpass', f: 260, gain: 0.12, env: 'swell' });
        strike(out, t + 0.34, 'woodheavy', { gain: 0.55, pitch: 1.1 });
        strike(out, t + 0.35, 'tiny', { gain: 0.18, pitch: 0.95 });
      }
    },
    mirrordoor(out, t, { open }) {
      strike(out, t + (open ? 0 : 0.33), 'plastic', { gain: 0.18, pitch: 2.2 });
      if (!open) {
        strike(out, t + 0.33, 'woodheavy', { gain: 0.3, pitch: 1.7 });
        strike(out, t + 0.335, 'glass', { gain: 0.05, damp: 0.5 });
      }
      hiss(out, t, { dur: 0.3, type: 'lowpass', f: 400, gain: 0.05, env: 'swell' });
    },
    lid(out, t, { open }) {
      if (open) {
        creak(out, t + 0.02, 0.26, { gain: 0.04, f0: 30, f1: 55, res: [700, 1600, 2900] });
        strike(out, t + 0.33, 'woodheavy', { gain: 0.25, pitch: 0.95 });
      } else {
        hiss(out, t + 0.1, { dur: 0.24, type: 'lowpass', f: 350, gain: 0.12, env: 'swell' });
        strike(out, t + 0.34, 'woodheavy', { gain: 0.75, pitch: 0.8 });
        for (let i = 0; i < 4; i++) strike(out, t + rand(0.35, 0.45), 'plastic', { gain: 0.05, pitch: rand(1, 2) });
      }
    },
    wicker(out, t, { open }) {
      crackle(out, t, 0.35, { rate: 110, f: 2200, gain: 0.11 });
      if (!open) strike(out, t + 0.33, 'box', { gain: 0.35, pitch: 1.4 });
      else strike(out, t + 0.33, 'box', { gain: 0.12, pitch: 1.6 });
    },
    toiletlid(out, t, { open }) {
      hiss(out, t, { dur: 0.3, type: 'lowpass', f: 380, gain: 0.06, env: 'swell' });
      strike(out, t + 0.33, 'plastic', { gain: open ? 0.25 : 0.55, pitch: 0.7 });
      strike(out, t + 0.335, 'ceramic', { gain: open ? 0.06 : 0.14, pitch: 0.6, damp: 0.5 });
    },
    curtain(out, t) {
      for (let i = 0; i < 11; i++) strike(out, t + Math.random() ** 1.4 * 0.45, 'tiny', { gain: rand(0.05, 0.11), pitch: rand(0.8, 1.1), damp: 1.5 });
      hiss(out, t, { dur: 0.5, f: 1400, f2: 900, q: 0.6, gain: 0.12, env: 'swell', rough: 0.3 });
      hiss(out, t, { dur: 0.5, type: 'lowpass', f: 380, gain: 0.1, env: 'swell' });
    },
    showercurtain(out, t) {
      for (let i = 0; i < 10; i++) strike(out, t + Math.random() ** 1.4 * 0.45, 'tiny', { gain: rand(0.05, 0.1), pitch: rand(0.95, 1.25), damp: 1.2 });
      crackle(out, t, 0.45, { rate: 90, f: 4200, gain: 0.07 });
      hiss(out, t, { dur: 0.5, f: 2500, f2: 1500, q: 0.6, gain: 0.08, env: 'swell' });
    },
    duvet(out, t) {
      // 被子掀动：60–120Hz 的空气"呼"声 + 布面摩擦颗粒 + 落下的闷响
      hiss(out, t, { dur: 0.5, f: 90, q: 1.5, gain: 0.5, env: 'swell' });
      rub(out, t, 0.5, { rate: 70, f0: 400, f1: 2500, gain: 0.14 });
      hiss(out, t + 0.42, { dur: 0.12, type: 'lowpass', f: 150, gain: 0.35 });
    },
    pillow(out, t) {
      hiss(out, t, { dur: 0.3, f: 110, q: 1.5, gain: 0.35, env: 'swell' });
      rub(out, t, 0.3, { rate: 50, f0: 500, f1: 2200, gain: 0.12 });
      hiss(out, t + 0.28, { dur: 0.1, type: 'lowpass', f: 180, gain: 0.4 });
    },
    // 拿起：软的东西是布料摩擦或纸的沙沙声，硬的东西是离开桌面那一下轻碰
    take(out, t, { mat, size }) {
      const pitch = sizePitch(mat, size);
      if (mat === 'cloth') {
        rub(out, t, rand(0.22, 0.32), { rate: 60, f0: 500, f1: 3000, gain: 0.14 });
        hiss(out, t, { dur: 0.25, f: 120, q: 1.2, gain: 0.15, env: 'swell' });
      } else if (mat === 'terry') {
        // 毛巾毛圈粗、厚：颗粒更低、更密、更闷
        rub(out, t, rand(0.25, 0.35), { rate: 90, f0: 300, f1: 1500, gain: 0.14, q: 0.9 });
        hiss(out, t, { dur: 0.28, f: 100, q: 1.2, gain: 0.18, env: 'swell' });
      } else if (mat === 'paper' && size > 0.08) {
        // 拿起一本书：书皮在表面上擦一下，一声闷闷的轻碰，偶尔书页翻动
        strike(out, t, 'box', { gain: 0.1, damp: 0.4, pitch: 1.3 });
        hiss(out, t, { dur: 0.06, f: 1500, q: 1, gain: 0.08, env: 'swell' });
        if (Math.random() < 0.4) crackle(out, t + 0.05, 0.08, { rate: 120, f: 3000, gain: 0.05 });
      } else if (mat === 'paper') {
        crackle(out, t, 0.2, { rate: 160, f: 3500, gain: 0.13 });
        hiss(out, t, { dur: 0.18, f: 3000, q: 0.5, gain: 0.06, env: 'swell' });
      } else {
        // 硬东西离开桌面：一下很轻、很快收住的碰，接一小段手指和表面的摩擦
        strike(out, t, mat, { gain: 0.12, pitch, damp: 0.3 });
        hiss(out, t + 0.004, { dur: rand(0.04, 0.08), f: rand(1200, 2800), q: 1.2, gain: 0.05, env: 'swell' });
      }
    },
    // 落地：东西本身响一下，地板（木地板或瓷砖）也响一点；硬的东西会再弹一下
    land(out, t, o) {
      const { mat, size = 0.05, surface } = o;
      const fl = floorMat();
      const pitch = sizePitch(mat, size) * (o.seedPitch || 1);
      const big = size > 0.15 ? 1.5 : 1;
      // 落在什么上面：地毯、床、布（软）；木家具；瓷砖；默认是房间地面
      const softFloor = ['rug', 'fabric', 'terry', 'paper'].includes(surface);
      const under = softFloor ? null : surface === 'wood' || surface === 'paint' ? 'woodheavy' : surface === 'tile' || surface === 'floortile' ? 'tile' : fl;
      if (mat === 'cloth' || mat === 'terry') {
        // 布落地："噗"一下，高频压得很低（两级低通），后面跟一小段布面摩擦，和压扁回弹对齐
        const s0 = noiseSrc(t, 0.22);
        const l1 = filter('lowpass', mat === 'terry' ? 170 : 220, 0.6);
        const l2 = filter('lowpass', mat === 'terry' ? 400 : 500, 0.6);
        const g = ctx.createGain();
        g.gain.value = 0;
        curve(g.gain, t, 0.22, (x) => 0.5 * big * ENV.perc(x));
        s0.connect(l1);
        l1.connect(l2);
        l2.connect(g);
        g.connect(out);
        rub(out, t + 0.05, 0.25, { rate: 40, f0: 300, f1: 1200, gain: 0.05 });
        // 落在硬地面上有一下很轻的接触声：瓷砖脆一点，地毯和床上没有
        if (under) strike(out, t, under, { gain: 0.05 * big, damp: 0.3 });
        if (under === 'tile') hiss(out, t, { dur: 0.04, f: 900, q: 1, gain: 0.04 });
      } else if (mat === 'paper') {
        // 薄的是"啪"，厚书多一下"咚"
        hiss(out, t, { dur: 0.05, type: 'lowpass', f: 1600, gain: 0.5 });
        hiss(out, t, { dur: 0.04, type: 'bandpass', f: 3000, q: 0.8, gain: 0.15 });
        // 三档：薄纸、平装书、精装书（多一下书脊磕地）
        if (under) strike(out, t, under, { gain: size > 0.14 ? 0.35 : size > 0.08 ? 0.22 : 0.08 });
        if (size > 0.14) strike(out, t + 0.004, 'box', { gain: 0.15, pitch: 1.4 });
        crackle(out, t + 0.02, 0.1, { rate: 120, f: 3000, gain: 0.08 });
      } else {
        // 硬东西：共振被接触面压住（软的面压得更多），起音一下接触噪声，下面的面也响一下，弹跳、晃动和动画对齐
        const hard = mat === 'ceramic' || mat === 'glass' || mat === 'metal';
        const damp = (hard ? 0.6 : 1.1) * (softFloor ? 0.15 : 1);
        strike(out, t, mat, { gain: 0.38, damp, pitch, maxF: softFloor ? 2000 : 15000 });
        hiss(out, t, { dur: rand(0.002, 0.005), type: softFloor ? 'lowpass' : 'bandpass', f: softFloor ? 600 : rand(3000, 7000), q: 0.7, gain: 0.2 });
        if (hard && !softFloor) crackle(out, t, rand(0.005, 0.02), { rate: 900, f: 5000, gain: 0.12 });
        if (softFloor) hiss(out, t, { dur: 0.06, type: 'lowpass', f: 400, gain: 0.12 * big });
        else {
          strike(out, t, under, { gain: 0.2 * big });
          hiss(out, t, { dur: 0.09, type: 'lowpass', f: 110, gain: 0.18 * big });
        }
        // 弹跳：间隔按指数递减随机（橡胶和动画一起用 o.bounces），硬东西 2–4 下
        const times = o.bounces || [];
        if (!o.bounces && mat !== 'box') {
          let d = rand(0.05, 0.11);
          let at = 0;
          for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++) {
            at += d;
            times.push(at);
            d *= rand(0.55, 0.7);
          }
        }
        let bg = mat === 'rubber' ? 0.17 : 0.06;
        for (const d of times) {
          strike(out, t + d, mat, { gain: bg, damp: damp * 0.7, pitch: pitch * rand(0.97, 1.03) });
          bg *= 0.45;
        }
        // 杯子、瓶子这类圆柱停下前滚一小段
        // 小车落地后轮子滚一段
        if (mat === 'metal' && !softFloor) hiss(out, t + 0.05, { dur: rand(0.2, 0.4), type: 'lowpass', f: 1200, gain: 0.06, env: 'perc', rough: 0.5 });
        if (o.rolls) hiss(out, t + (times[times.length - 1] || 0), { dur: rand(0.3, 0.6), type: 'lowpass', f: 800, gain: 0.08, env: 'perc', rough: 0.4 });
      }
    },
    knock(out, t) {
      strike(out, t, 'wood', { gain: 0.3 });
    },
    squeak(out, t) {
      // 捏小鸭：捏下去一声"吱"，松手时空气回灌，再一声更高更短的；带气声和不规则的抖动
      const one = (at, base, d, gain) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        const jit = Array.from({ length: 12 }, () => rand(-45, 45));
        curve(o.frequency, at, d, (x) => base * (1 + 0.45 * Math.sin(Math.PI * Math.min(1, x * 1.4))) + jit[Math.floor(x * 11.99)]);
        const g = ctx.createGain();
        g.gain.value = 0;
        curve(g.gain, at, d, (x) => gain * ENV.hold(x));
        o.connect(g);
        for (const [f, q] of [[1300, 3], [2700, 4]]) {
          const b = filter('bandpass', f, q);
          g.connect(b);
          b.connect(out);
        }
        o.start(at);
        o.stop(at + d + 0.02);
        hiss(out, at, { dur: d, f: 3000, q: 1.5, gain: gain * 0.5, env: 'swell' });
      };
      const base = rand(800, 950);
      one(t, base, 0.3, 0.12);
      one(t + 0.36, base * 1.2, 0.15, 0.08);
      strike(out, t, 'rubber', { gain: 0.15 });
    },
    plush(out, t) {
      // 捏玩偶：填充棉被压紧的闷声 + 棉絮的细碎声，没有任何振荡器
      hiss(out, t, { dur: 0.32, type: 'lowpass', f: 380, q: 0.8, gain: 0.3, env: 'swell' });
      rub(out, t, 0.32, { rate: 90, f0: 700, f1: 2500, gain: 0.06 });
      crackle(out, t + 0.05, 0.25, { rate: 120, f: 1800, gain: 0.04 });
    },
    coins(out, t) {
      shake(out, t, { mat: 'tiny', pitch: 1.3, damp: 0.5 }, { mat: 'ceramic', pitch: 0.45 }, { hits: 18, gain: 0.08 });
    },
    crayons(out, t) {
      shake(out, t, { mat: 'plastic', pitch: 2.3 }, { mat: 'ceramic', pitch: 0.6 }, { hits: 6, gain: 0.1 });
    },
    rattle(out, t) {
      shake(out, t, { mat: 'plastic', pitch: 1.8 }, { mat: 'ceramic', pitch: 0.7 }, { hits: 4, gain: 0.12 });
    },
    glassrattle(out, t) {
      shake(out, t, { mat: 'plastic', pitch: 1.6 }, { mat: 'glass', pitch: 0.6 }, { hits: 4, gain: 0.12 });
    },
    beanbag(out, t) {
      crackle(out, t, 0.45, { rate: 380, f: 1500, gain: 0.07 });
      hiss(out, t, { dur: 0.45, type: 'lowpass', f: 500, gain: 0.18, env: 'swell' });
    },
    paperflap(out, t) {
      crackle(out, t, 0.14, { rate: 160, f: 3200, gain: 0.2 });
      hiss(out, t, { dur: 0.12, f: 1800, q: 0.6, gain: 0.25, env: 'swell' });
    },
    snowglobe(out, t) {
      for (let i = 0; i < 2; i++) {
        hiss(out, t + i * 0.2, { dur: 0.16, type: 'lowpass', f: 700, gain: 0.12, env: 'swell' });
        for (let k = 0; k < 6; k++) bubble(out, t + i * 0.2 + Math.random() * 0.14, rand(400, 900), 0.015, 0.012);
      }
      strike(out, t + 0.02, 'glass', { gain: 0.05, damp: 0.4 });
    },
    roll(out, t) {
      // 蜡笔在桌面上滚：低通的滚动噪声 + 每转一圈一下轻响
      hiss(out, t, { dur: 0.35, type: 'lowpass', f: 900, gain: 0.12, env: 'swell', rough: 0.3 });
      for (let i = 0; i < 5; i++) strike(out, t + 0.03 + i * 0.065, 'plastic', { gain: 0.05 * (1 - i * 0.15), pitch: 2.2, damp: 0.4 });
    },
    tick(out, t) {
      strike(out, t, 'plastic', { gain: 0.2, pitch: 2.2, damp: 0.5 });
    },
    marbles(out, t) {
      shake(out, t, { mat: 'glass', pitch: 1.4, damp: 0.25 }, { mat: 'glass', pitch: 0.5 }, { hits: 9, gain: 0.1 });
    },
    // 门锁着：把手压下去弹回来，锁舌撞一下
    doorknob(out, t) {
      strike(out, t, 'metal', { gain: 0.12, pitch: 1.6, damp: 0.2 });
      strike(out, t + 0.05, 'woodheavy', { gain: 0.25, pitch: 1.2 });
      strike(out, t + 0.07, 'metal', { gain: 0.1, pitch: 2.4, damp: 0.15 });
      strike(out, t + 0.22, 'metal', { gain: 0.14, pitch: 1.9, damp: 0.25 });
    },
    paperroll(out, t) {
      // 卷纸转：卷轴每转一圈两三下塑料咔哒，纸面沙沙，最后撕一下
      for (let i = 0; i < 6; i++) strike(out, t + i * 0.07 + rand(-0.01, 0.01), 'plastic', { gain: 0.12, pitch: rand(1.6, 2), damp: 0.5 });
      rub(out, t, 0.45, { rate: 60, f0: 1500, f1: 4000, gain: 0.08 });
      crackle(out, t + 0.45, 0.1, { rate: 400, f: 3500, gain: 0.25 });
    },
    // 开关：塑料翘板两段咔哒
    switch(out, t) {
      strike(out, t, 'plastic', { gain: 0.3, pitch: 3 });
      strike(out, t + 0.012, 'plastic', { gain: 0.15, pitch: 2.4 });
      hiss(out, t, { dur: 0.003, type: 'highpass', f: 5000, gain: 0.2 });
    },
    faucet(out, t, { on }) {
      creak(out, t, 0.12, { gain: 0.03, f0: 80, f1: 120, res: [1800, 3200, 5200] });
      strike(out, t + 0.12, 'metal', { gain: 0.06, pitch: 1.8, damp: 0.2 });
      if (!on) return;
      const d = 2.6;
      // 水柱打在盆里：几个 1–3kHz 共振峰的湍流噪声，加每秒三百来个水花颗粒（振幅按 1/f 随机），整体 3–8Hz 起伏
      const lfo = (x) => 0.75 + 0.25 * Math.sin(x * d * 2 * Math.PI * 5.3) * Math.sin(x * d * 2 * Math.PI * 3.1 + 1);
      for (const [f, q, g] of [[1200, 2.5, 0.09], [2100, 3, 0.07], [3000, 3, 0.04], [350, 1.5, 0.08]]) hiss(out, t + 0.1, { dur: d, f: f * rand(0.9, 1.1), q, gain: g, env: 'hold', rough: 0.4 });
      let at = t + 0.12;
      while (at < t + d) {
        const x = (at - t) / d;
        const f = 1000 * 5 ** Math.random();
        hiss(out, at, { dur: rand(0.003, 0.015), f, q: 1.5, gain: (0.09 * 1000) / f * lfo(x) * Math.min(1, (t + d - at) / 0.3) });
        at += 1 / rand(250, 400);
      }
      for (let i = 0; i < 20; i++) bubble(out, t + 0.15 + Math.random() * (d - 0.4), rand(500, 1300), rand(0.01, 0.02), rand(0.008, 0.02));
      // 关水：尾巴收住，再滴两滴
      bubble(out, t + d + 0.45, rand(800, 1100), 0.04, 0.04);
      bubble(out, t + d + 1.0, rand(700, 1000), 0.03, 0.05);
    },
    flush(out, t) {
      strike(out, t, 'plastic', { gain: 0.35, pitch: 1.2 });
      strike(out, t + 0.06, 'ceramic', { gain: 0.08, pitch: 0.5, damp: 0.4 });
      const d = 2.8;
      hiss(out, t + 0.15, { dur: d, type: 'lowpass', f: 2600, f2: 500, q: 0.7, gain: 0.35, env: 'swell', rough: 0.3 });
      hiss(out, t + 0.2, { dur: d * 0.8, f: 300, q: 1, gain: 0.15, env: 'swell' });
      for (let i = 0; i < 30; i++) bubble(out, t + 0.4 + Math.random() * d * 0.7, rand(180, 700), rand(0.02, 0.05), rand(0.02, 0.05));
      // 漩涡：一个共振峰从 300Hz 扫到 120Hz；快抽干时一串咕噜
      hiss(out, t + 0.6, { dur: 1.8, f: 300, f2: 120, q: 4, gain: 0.25, env: 'swell', rough: 0.3 });
      for (let i = 0; i < 14; i++) bubble(out, t + d - 0.2 + i * rand(0.04, 0.09), rand(150, 400), 0.06, rand(0.03, 0.06));
      // 补水：带通从 1.2kHz 慢慢滑到 400Hz，淡入淡出
      hiss(out, t + d - 0.4, { dur: 2.4, f: 1200, f2: 400, q: 1.5, gain: 0.06, env: 'swell', rough: 0.2 });
    },
    alarm(out, t) {
      for (let i = 0; i < 26; i++) {
        strike(out, t + i / 18, 'metal', { gain: 0.11, pitch: i % 2 ? 2.15 : 2.3, damp: 0.6 });
        strike(out, t + i / 18, 'plastic', { gain: 0.03, pitch: 3 });
      }
    },
    scale(out, t) {
      strike(out, t, 'plastic', { gain: 0.2, pitch: 1.3 });
      // 电子秤的蜂鸣片：方波过 3kHz 窄带，响得短
      strike(out, t, 'plastic', { gain: 0.15, pitch: 0.8 });
      hiss(out, t, { dur: 0.03, type: 'lowpass', f: 200, gain: 0.2 });
      for (const at of [0.25, 0.4]) {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = 3000;
        const b = filter('bandpass', 3000, 8);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t + at);
        g.gain.linearRampToValueAtTime(0.05, t + at + 0.002);
        g.gain.setTargetAtTime(0, t + at + 0.06, 0.01);
        o.connect(b);
        b.connect(g);
        g.connect(out);
        o.start(t + at);
        o.stop(t + at + 0.15);
      }
    },
    spray(out, t) {
      strike(out, t, 'plastic', { gain: 0.2, pitch: 2 });
      hiss(out, t + 0.03, { dur: 0.55, type: 'highpass', f: 3500, q: 0.7, gain: 0.18, env: 'perc' });
      hiss(out, t + 0.03, { dur: 0.5, f: 6500, q: 0.8, gain: 0.07, env: 'perc' });
    },
    pump(out, t) {
      strike(out, t, 'plastic', { gain: 0.25, pitch: 1.6 });
      hiss(out, t + 0.04, { dur: 0.16, f: 900, q: 1.2, gain: 0.1, env: 'swell' });
      for (let i = 0; i < 3; i++) bubble(out, t + 0.06 + i * 0.04, rand(300, 600), 0.03, 0.015);
      strike(out, t + 0.2, 'plastic', { gain: 0.12, pitch: 1.4 });
    },
    hairdryer(out, t) {
      strike(out, t, 'plastic', { gain: 0.3, pitch: 2.6 });
      // 电机：基频 0.3 秒内爬到 220Hz 左右，带 2、3 次谐波；关掉时 0.5 秒降下来。风噪跟着转速有 6Hz 的起伏
      const d = 2;
      const up = 0.3 / d;
      const down = 0.5 / d;
      const rpm = (x) => (x < up ? x / up : x > 1 - down ? (1 - x) / down : 1);
      const f0 = rand(200, 240);
      for (const [h, a] of [[1, 0.05], [2, 0.03], [3, 0.018]]) {
        const o = ctx.createOscillator();
        o.type = h === 1 ? 'sawtooth' : 'sine';
        curve(o.frequency, t, d, (x) => Math.max(20, f0 * h * rpm(x)));
        const g = ctx.createGain();
        g.gain.value = 0;
        curve(g.gain, t, d, (x) => a * rpm(x));
        const b = filter('lowpass', 1600, 0.8);
        o.connect(g);
        g.connect(b);
        b.connect(out);
        o.start(t);
        o.stop(t + d + 0.02);
      }
      const s = noiseSrc(t, d);
      const bp = filter('bandpass', 1100, 0.5);
      const g = ctx.createGain();
      g.gain.value = 0;
      curve(g.gain, t, d, (x) => 0.22 * rpm(x) ** 1.5 * (1 + 0.15 * Math.sin(x * d * Math.PI * 2 * 6)), 160);
      s.connect(bp);
      bp.connect(g);
      g.connect(out);
      strike(out, t + d - 0.5, 'plastic', { gain: 0.2, pitch: 2.4 });
    },
    // 首饰盒：开盖放一小段八音盒
    musicbox(out, t, { open }) {
      strike(out, t + (open ? 0 : 0.3), 'wood', { gain: open ? 0.1 : 0.25, pitch: 1.8 });
      if (!open) return;
      const tune = [0, 0, 7, 7, 9, 9, 7, 5, 5, 4, 4, 2, 2, 0];
      tune.forEach((s, i) => note(out, t + 0.25 + i * 0.2 + rand(-0.01, 0.01), 1047 * 2 ** (s / 12), { gain: 0.07, tau: 0.35, partials: [[1, 1], [3, 0.12], [5.2, 0.05]] }));
    },
    zip(out, t, { open }) {
      // 拉链：每秒 100 个左右的齿声，3–6kHz，比底下的布摩擦响得多
      const d = 0.4;
      let at = t;
      let i = 0;
      while (at < t + d) {
        const x = (at - t) / d;
        hiss(out, at, { dur: 0.003, f: open ? 3200 + x * 2500 : 5700 - x * 2500, q: 3, gain: rand(0.3, 0.55) });
        strike(out, at, 'tiny', { gain: 0.03, pitch: 1.6, damp: 0.3 });
        at += (1 / rand(80, 120)) * (1 - 0.3 * Math.sin(Math.PI * x));
        i++;
      }
      rub(out, t, d, { rate: 40, f0: 800, f1: 2000, gain: 0.04 });
    },
    frame(out, t) {
      strike(out, t, 'wood', { gain: 0.2, pitch: 1.6 });
      hiss(out, t, { dur: 0.12, f: 1800, q: 1, gain: 0.04, env: 'swell' });
      strike(out, t + 0.13, 'wood', { gain: 0.08, pitch: 1.9 });
    },
    binlid(out, t, { open }) {
      strike(out, t, 'metal', { gain: 0.08, pitch: 2.6, damp: 0.3 });
      strike(out, t + (open ? 0.3 : 0.33), 'metal', { gain: open ? 0.15 : 0.35, pitch: 0.9, damp: 0.5 });
    },
    found(out, t) {
      note(out, t, 1319, { gain: 0.18, tau: 0.5 });
      note(out, t + 0.1, 1976, { gain: 0.18, tau: 0.7 });
      crackle(out, t + 0.05, 0.4, { rate: 40, f: 8000, gain: 0.04 });
    },
    win(out, t) {
      [1047, 1319, 1568, 2093].forEach((f, i) => note(out, t + i * 0.12, f, { gain: 0.16, tau: i === 3 ? 1.2 : 0.5 }));
      for (const f of [523, 659, 784]) note(out, t + 0.5, f, { gain: 0.06, tau: 1.2, partials: [[1, 1], [2, 0.3]] });
    },
  };

  // ---------- 环境声：卧室有窗外的鸟叫和床头闹钟的嘀嗒，卫生间有排气扇和水龙头滴水 ----------
  let amb = null;
  function ambient(key) {
    if (amb) amb.stop();
    const out = ctx.createGain();
    out.gain.value = 0;
    out.gain.linearRampToValueAtTime(1, ctx.currentTime + 1.5);
    out.connect(dry);
    const longSrc = (type, f, q, gain) => {
      const s = ctx.createBufferSource();
      s.buffer = noise;
      s.loop = true;
      const b = filter(type, f, q);
      const g = ctx.createGain();
      g.gain.value = gain;
      s.connect(b);
      b.connect(g);
      g.connect(out);
      s.start();
      return s;
    };
    const nodes = [];
    const timers = [];
    const every = (min, max, fn) => {
      const tick = () => {
        fn(ctx.currentTime + 0.05);
        timers.push(setTimeout(tick, rand(min, max) * 1000));
      };
      timers.push(setTimeout(tick, rand(min, max) * 500));
    };
    if (key === 'bathroom') {
      nodes.push(longSrc('bandpass', 170, 0.6, 0.05), longSrc('highpass', 4000, 0.5, 0.004));
      // 排气扇电机：50Hz 和 2、3 次谐波，音量 0.2Hz 慢慢起伏
      const hg = ctx.createGain();
      hg.gain.value = 0.004;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 0.2;
      const lg = ctx.createGain();
      lg.gain.value = 0.0012;
      lfo.connect(lg);
      lg.connect(hg.gain);
      lfo.start();
      nodes.push(lfo);
      for (const [h, a] of [[50, 1], [100, 0.6], [150, 0.35]]) {
        const o = ctx.createOscillator();
        o.frequency.value = h * rand(0.995, 1.005);
        const og = ctx.createGain();
        og.gain.value = a;
        o.connect(og);
        og.connect(hg);
        o.start();
        nodes.push(o);
      }
      hg.connect(out);
      const drip = voice(-0.4, 1);
      every(2.5, 6, (t) => {
        bubble(drip, t, rand(700, 1100), 0.05, rand(0.03, 0.06));
        strike(drip, t, 'ceramic', { gain: 0.012, pitch: 1.4 });
      });
    } else {
      nodes.push(longSrc('lowpass', 260, 0.5, 0.03));
      const birds = voice(0.35, 1);
      const lp = filter('lowpass', 5000, 0.7);
      lp.connect(birds);
      // 鸟叫：一声 2–3 个音节，每个音节快速上下滑，带 8–20Hz 的颤音，叠一点带通噪声当气声
      every(5, 12, (t) => {
        const calls = 1 + Math.floor(Math.random() * 3);
        const f = rand(2800, 4200);
        let at = t;
        for (let c = 0; c < calls; c++) {
          const syl = 2 + Math.floor(Math.random() * 2);
          for (let i = 0; i < syl; i++) {
            const d = rand(0.05, 0.11);
            const vib = rand(8, 20);
            const up = rand(-0.3, 0.35);
            // FM：载波上滑，调制比 2.3，调制深度随音节起伏，带出谐波和沙哑感
            const o = ctx.createOscillator();
            curve(o.frequency, at, d, (x) => f * (1 + up * x) * (1 + 0.06 * Math.sin(x * d * vib * Math.PI * 2)));
            const mod = ctx.createOscillator();
            curve(mod.frequency, at, d, (x) => f * 2.3 * (1 + up * x));
            const mg = ctx.createGain();
            mg.gain.value = 0;
            curve(mg.gain, at, d, (x) => f * 0.6 * ENV.swell(x));
            mod.connect(mg);
            mg.connect(o.frequency);
            mod.start(at);
            mod.stop(at + d + 0.01);
            const g = ctx.createGain();
            g.gain.value = 0;
            curve(g.gain, at, d, (x) => 0.011 * ENV.swell(x));
            o.connect(g);
            g.connect(lp);
            o.start(at);
            o.stop(at + d + 0.01);
            hiss(lp, at, { dur: d, f: f * 1.1, q: 6, gain: 0.004, env: 'swell' });
            at += d + rand(0.02, 0.05);
          }
          at += rand(0.25, 0.6);
        }
      });
      // 窗外远处的车流：很轻的低频噪声
      nodes.push(longSrc('lowpass', 400, 0.5, 0.012));
      const clock = voice(-0.2, 1);
      every(0.98, 1.02, (t) => strike(clock, t, 'plastic', { gain: 0.012, pitch: 4, damp: 0.5 }));
    }
    amb = {
      stop() {
        timers.forEach(clearTimeout);
        out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
        for (const n of nodes) n.stop(ctx.currentTime + 1);
      },
    };
  }

  return {
    setRoom,
    ambient,
    has: (name) => Boolean(S[name]),
    play(name, o = {}, at = 0) {
      const fn = S[name];
      if (!fn) return;
      const lv = (name === 'take' || name === 'land' ? MAT_LEVEL[name][o.mat] : LEVEL[name]) ?? 1;
      const lp = SOFT_LP[name] ?? ((name === 'take' || name === 'land') && SOFT_LP[o.mat]) ?? 0;
      const lvOpen = name === 'drawer' && o.open ? 2.6 : 1;
      const out = voice(o.pan ?? 0, (o.gain ?? 1) * lv * lvOpen * rand(0.88, 1.08), lp || 0);
      fn(out, ctx.currentTime + 0.01 + at, o);
    },
  };
}

export const SOUND_NAMES = [
  'drawer', 'door', 'mirrordoor', 'lid', 'wicker', 'toiletlid', 'curtain', 'showercurtain', 'duvet', 'pillow',
  'take', 'land', 'knock', 'squeak', 'plush', 'coins', 'crayons', 'rattle', 'glassrattle', 'switch', 'faucet',
  'flush', 'alarm', 'scale', 'spray', 'pump', 'hairdryer', 'musicbox', 'zip', 'frame', 'binlid', 'marbles', 'doorknob', 'paperroll', 'beanbag', 'paperflap', 'snowglobe', 'tick', 'roll', 'found', 'win',
];

export function createSfx() {
  let ctx = null;
  let e = null;
  let room = 'bedroom';
  return {
    unlock() {
      if (ctx) {
        if (ctx.state === 'suspended') ctx.resume();
        return;
      }
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        const master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(ctx.destination);
        e = engine(ctx, master);
        e.setRoom(room);
        e.ambient(room);
      } catch {
        ctx = null;
      }
    },
    setRoom(key) {
      room = key;
      if (!e) return;
      e.setRoom(key);
      e.ambient(key);
    },
    play(name, o, at) {
      if (e) e.play(name, o, at);
    },
  };
}

// 测试用：离线渲染一个声音，返回 AudioBuffer
export function renderSfx(name, o = {}, room = 'bedroom', seconds = 3) {
  const ctx = new OfflineAudioContext(2, Math.floor(44100 * seconds), 44100);
  const e = engine(ctx, ctx.destination);
  e.setRoom(room);
  e.play(name, o);
  return ctx.startRendering();
}
