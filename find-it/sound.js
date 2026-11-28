// 找一找音效：Web Audio 实时合成，不用音频文件。第一次点击时才创建 AudioContext。

const TONES = {
  open: [{ type: 'triangle', freq: 220, freqEnd: 160, at: 0, dur: 0.12, peak: 0.12 }],
  close: [{ type: 'triangle', freq: 180, freqEnd: 120, at: 0, dur: 0.1, peak: 0.12 }],
  take: [{ type: 'sine', freq: 520, freqEnd: 300, at: 0, dur: 0.16, peak: 0.08 }],
  nope: [
    { type: 'square', freq: 330, at: 0, dur: 0.08, peak: 0.04 },
    { type: 'square', freq: 262, at: 0.09, dur: 0.12, peak: 0.04 },
  ],
  found: [
    { type: 'sine', freq: 988, at: 0, dur: 0.25, peak: 0.16 },
    { type: 'sine', freq: 1319, at: 0.09, dur: 0.3, peak: 0.16 },
  ],
  win: [
    { type: 'triangle', freq: 523, at: 0, dur: 0.18, peak: 0.18 },
    { type: 'triangle', freq: 659, at: 0.12, dur: 0.18, peak: 0.18 },
    { type: 'triangle', freq: 784, at: 0.24, dur: 0.18, peak: 0.18 },
    { type: 'triangle', freq: 1047, at: 0.36, dur: 0.5, peak: 0.18 },
  ],
};

const FLOOR = 0.0001;

export function createSfx() {
  let ctx = null;
  let master = null;

  function tone(n) {
    const t0 = ctx.currentTime + n.at;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = n.type;
    osc.frequency.setValueAtTime(n.freq, t0);
    if (n.freqEnd) osc.frequency.exponentialRampToValueAtTime(n.freqEnd, t0 + n.dur);
    g.gain.setValueAtTime(FLOOR, t0);
    g.gain.exponentialRampToValueAtTime(n.peak, t0 + 0.005);
    g.gain.exponentialRampToValueAtTime(FLOOR, t0 + n.dur);
    osc.connect(g);
    g.connect(master);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
    osc.start(t0);
    osc.stop(t0 + n.dur + 0.02);
  }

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
        master = ctx.createGain();
        master.gain.value = 0.9;
        master.connect(ctx.destination);
      } catch {
        ctx = null;
      }
    },
    play(name) {
      if (!ctx || !TONES[name]) return;
      for (const n of TONES[name]) tone(n);
    },
  };
}
