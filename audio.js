// All sound is synthesised at runtime with the Web Audio API: no audio files,
// nothing to license, nothing to download.
export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.nextPad = 0;
    this.nextPluck = 0;
    this.nextBird = 0;
    this.chordIndex = 0;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -18;
    this.comp.ratio.value = 6;
    this.master.connect(this.comp).connect(ctx.destination);

    // shared noise buffer
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;

    // a little space
    this.delay = ctx.createDelay(0.6);
    this.delay.delayTime.value = 0.32;
    this.fb = ctx.createGain();
    this.fb.gain.value = 0.32;
    this.delay.connect(this.fb).connect(this.delay);
    const wet = ctx.createGain();
    wet.gain.value = 0.5;
    this.delay.connect(wet).connect(this.master);
    this.wet = wet;

    this.buildWind();
    this.master.gain.linearRampToValueAtTime(0.85, ctx.currentTime + 2.5);
  }

  buildWind() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf; src.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 380; lp.Q.value = 0.6;
    const g = ctx.createGain(); g.gain.value = 0.16;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
    const lfoG = ctx.createGain(); lfoG.gain.value = 180;
    lfo.connect(lfoG).connect(lp.frequency);
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.043;
    const lfo2G = ctx.createGain(); lfo2G.gain.value = 0.06;
    lfo2.connect(lfo2G).connect(g.gain);
    src.connect(lp).connect(g).connect(this.master);
    src.start(); lfo.start(); lfo2.start();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.linearRampToValueAtTime(m ? 0 : 0.85, this.ctx.currentTime + 0.2);
  }

  env(node, peak, attack, decay, t0 = 0) {
    const ctx = this.ctx, t = ctx.currentTime + t0;
    node.gain.cancelScheduledValues(t);
    node.gain.setValueAtTime(0.0001, t);
    node.gain.linearRampToValueAtTime(peak, t + attack);
    node.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  }

  noise(dur, filterType, freq, q, peak) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const f = ctx.createBiquadFilter();
    f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    this.env(g, peak, 0.005, dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(); src.stop(ctx.currentTime + dur + 0.1);
    return f;
  }

  footstep(run = false) {
    if (!this.ctx) return;
    this.noise(run ? 0.1 : 0.13, 'bandpass', run ? 1500 : 1100, 1.1, run ? 0.28 : 0.2);
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine'; o.frequency.value = 70 + Math.random() * 30;
    const g = ctx.createGain();
    this.env(g, 0.12, 0.005, 0.09);
    o.connect(g).connect(this.master);
    o.start(); o.stop(ctx.currentTime + 0.15);
  }

  strike() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const f = this.noise(0.22, 'bandpass', 700, 0.9, 0.3);
    f.frequency.setValueAtTime(500, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(3200, ctx.currentTime + 0.18);
    for (const [hz, gain] of [[1450, 0.12], [2190, 0.08]]) {
      const o = ctx.createOscillator();
      o.type = 'triangle'; o.frequency.value = hz * (0.98 + Math.random() * 0.04);
      const g = ctx.createGain();
      this.env(g, gain, 0.004, 0.3);
      o.connect(g).connect(this.master);
      o.start(); o.stop(ctx.currentTime + 0.4);
    }
  }

  hit() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(60, ctx.currentTime + 0.18);
    const g = ctx.createGain();
    this.env(g, 0.4, 0.004, 0.22);
    o.connect(g).connect(this.master);
    o.start(); o.stop(ctx.currentTime + 0.3);
    this.noise(0.14, 'lowpass', 900, 0.7, 0.3);
  }

  hurt() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(320, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(120, ctx.currentTime + 0.2);
    const g = ctx.createGain();
    this.env(g, 0.16, 0.005, 0.25);
    o.connect(g).connect(this.master);
    o.start(); o.stop(ctx.currentTime + 0.35);
  }

  growl() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = 62;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 17;
    const lg = ctx.createGain(); lg.gain.value = 22;
    lfo.connect(lg).connect(o.frequency);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = ctx.createGain();
    this.env(g, 0.22, 0.06, 0.55);
    o.connect(lp).connect(g).connect(this.master);
    o.start(); lfo.start();
    o.stop(ctx.currentTime + 0.8); lfo.stop(ctx.currentTime + 0.8);
  }

  death() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(38, ctx.currentTime + 0.9);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = ctx.createGain();
    this.env(g, 0.24, 0.02, 0.95);
    o.connect(lp).connect(g).connect(this.master);
    o.start(); o.stop(ctx.currentTime + 1.1);
  }

  pluck(freq, gain = 0.09, when = 0) {
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = 'triangle'; o.frequency.value = freq;
    const o2 = ctx.createOscillator();
    o2.type = 'sine'; o2.frequency.value = freq * 2.01;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g); o2.connect(g);
    g.connect(this.master); g.connect(this.delay);
    o.start(t); o2.start(t);
    o.stop(t + 1.0); o2.stop(t + 1.0);
  }

  pad(freqs, when = 0, dur = 7) {
    const ctx = this.ctx;
    const t = ctx.currentTime + when;
    for (const f of freqs) {
      for (const det of [-4, 4]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f * (1 + det / 1200);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 0.7;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(0.035, t + 2.2);
        g.gain.linearRampToValueAtTime(0.0001, t + dur);
        o.connect(lp).connect(g).connect(this.master);
        o.start(t); o.stop(t + dur + 0.2);
      }
    }
  }

  bird() {
    const ctx = this.ctx;
    const notes = 2 + Math.floor(Math.random() * 3);
    let when = 0;
    for (let i = 0; i < notes; i++) {
      const t = ctx.currentTime + when;
      const o = ctx.createOscillator();
      o.type = 'sine';
      const base = 1900 + Math.random() * 900;
      o.frequency.setValueAtTime(base, t);
      o.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.7), t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(g).connect(this.master);
      o.start(t); o.stop(t + 0.12);
      when += 0.09 + Math.random() * 0.1;
    }
  }

  // called every frame: schedules music and birds a little ahead
  tick() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const chords = [[110, 164.81, 220], [87.31, 130.81, 174.61], [130.81, 196, 261.63], [98, 146.83, 196]];
    if (this.nextPad < now + 0.2) {
      this.pad(chords[this.chordIndex % chords.length], 0.05, 8);
      this.chordIndex++;
      this.nextPad = now + 8;
    }
    if (this.nextPluck < now + 0.2) {
      const scale = [440, 523.25, 587.33, 659.25, 783.99, 880];
      if (Math.random() < 0.75) this.pluck(scale[Math.floor(Math.random() * scale.length)], 0.055);
      this.nextPluck = now + 1.1 + Math.random() * 1.8;
    }
    if (this.nextBird < now + 0.2) {
      this.bird();
      this.nextBird = now + 4 + Math.random() * 7;
    }
  }
}
