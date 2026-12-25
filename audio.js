// Al-Arbaa — sound.  Owner: audio/cinematics team.
//
// Two jobs: play the physical sounds of the world from one downloaded sprite,
// and run the score. Everything here is either a CC0 recording (see LICENCES.md)
// or synthesised on the fly, so the whole audio payload is one 84 KB request.
//
// Public surface (kept compatible with the placeholder synth it replaces, so
// slice.js only has to swap the import):
//   init()            first user gesture
//   tick()            once per frame
//   setMuted(b)       mute everything
//   footstep(run)     stride on stone
//   strike()          sword swing through air
//   hit()             sword meets enemy
//   hurt()            the player takes a hit
//   growl()           enemy winds up
//   death()           enemy dies
//   loot(tier)        'common' | 'rare' | 'epic'
//   levelUp()  boss()  ui()  door()  parry()
//   setIntensity(v)   0 = calm, 1 = combat, 2 = boss
//   setMusicMode(m)   'menu' | 'explore' | 'combat' | 'boss' | 'victory' | 'off'
//   stats()           for the debug overlay

const SR_LOAD_TIMEOUT = 12000;

// name, sprite offset (s), length (s) — generated from the sprite build.
const SFX = {
  step1: { off: 0.000, dur: 0.300 },
  step2: { off: 0.420, dur: 0.300 },
  step3: { off: 0.840, dur: 0.300 },
  step4: { off: 1.260, dur: 0.300 },
  step5: { off: 1.680, dur: 0.300 },
  step6: { off: 2.100, dur: 0.300 },
  swing1: { off: 2.520, dur: 0.125 },
  swing2: { off: 2.765, dur: 0.140 },
  swing3: { off: 3.025, dur: 0.123 },
  swing4: { off: 3.268, dur: 0.068 },
  hit1: { off: 3.457, dur: 0.360 },
  hit2: { off: 3.937, dur: 0.358 },
  hit3: { off: 4.415, dur: 0.330 },
  flesh1: { off: 4.864, dur: 0.400 },
  heavy1: { off: 5.384, dur: 0.450 },
  heavy2: { off: 5.954, dur: 0.338 },
  boom1: { off: 6.412, dur: 0.488 },
  steel1: { off: 7.021, dur: 0.305 },
  steel2: { off: 7.446, dur: 0.443 },
  armor1: { off: 8.009, dur: 0.314 },
  cloth1: { off: 8.443, dur: 0.251 },
  coin1: { off: 8.814, dur: 0.548 },
  coin2: { off: 9.482, dur: 0.550 },
  gem1: { off: 10.152, dur: 0.115 },
  growl1: { off: 10.387, dur: 0.330 },
  growl2: { off: 10.837, dur: 0.450 },
  growl3: { off: 11.407, dur: 0.310 },
  ui1: { off: 11.837, dur: 0.121 },
  ui2: { off: 12.079, dur: 0.199 },
  door1: { off: 12.397, dur: 0.802 }
};

const SCALE_HIJAZ = [0, 1, 4, 5, 7, 8, 10];      // D Eb F# G A Bb C
const SCALE_NAHAWAND = [0, 2, 3, 5, 7, 8, 10];   // D E F G A Bb C — softer, for menu
const ROOTS = [146.83, 174.61, 220.0, 196.0];    // D3  F3  A3  G3

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

export class Sound {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.intensity = 0;
    this.mode = 'explore';
    this.buf = null;          // the sfx sprite
    this.loading = null;
    this.voices = 0;
    this.lastStep = 0;
    this.stepIdx = 0;
    // score state
    this.s = {
      nextBeat: 0, beat: 0, bar: 0, root: 0, sectionUntil: 0,
      nextPhrase: 0, nextDrum: 0, nextDrip: 0, nextCrackle: 0, nextMoan: 0,
      lastPluck: 0, mood: 0
    };
  }

  // ---------------------------------------------------------------- setup
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    let ctx;
    try { ctx = new AC({ latencyHint: 'interactive' }); } catch (e) { ctx = new AC(); }
    this._attachCtx(ctx, false);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (!this.ctx) return;
        if (document.hidden) this.ctx.suspend().catch(() => {});
        else this.ctx.resume().catch(() => {});
      });
    }
    if (typeof window !== 'undefined') window.__audio = this;
  }

  // Builds the whole graph on a given context. `isolated` skips the sprite, the
  // room tone and the score scheduler, so a single sound can be rendered offline
  // and measured on its own.
  _attachCtx(ctx, isolated) {
    this.ctx = ctx;
    const now = ctx.currentTime;

    // master → soft limiter → out
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.comp = ctx.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 24;
    this.comp.ratio.value = 8;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.22;
    this.master.connect(this.comp).connect(ctx.destination);
    this.master.gain.linearRampToValueAtTime(0.9, now + (isolated ? 0.02 : 1.6));

    // buses
    this.busSfx = this._bus(0.85);
    this.busMusic = this._bus(0.62);
    this.busAmb = this._bus(0.42);

    // room: generated impulse, no download
    this.rev = ctx.createConvolver();
    this.rev.buffer = this._impulse(isolated ? 1.2 : 2.6, 2.4);
    this.revOut = ctx.createGain();
    this.revOut.gain.value = 0.5;
    this.rev.connect(this.revOut).connect(this.master);
    this.sendMusic = ctx.createGain(); this.sendMusic.gain.value = 0.5; this.sendMusic.connect(this.rev);
    this.sendSfx = ctx.createGain(); this.sendSfx.gain.value = 0.22; this.sendSfx.connect(this.rev);
    this.sendAmb = ctx.createGain(); this.sendAmb.gain.value = 0.4; this.sendAmb.connect(this.rev);

    // one noise buffer for the whole session
    const n = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < n; i++) nd[i] = Math.random() * 2 - 1;

    this.stats_ = { sprite: 0, plays: 0, fallbacks: 0 };
    if (isolated) { this.ready = true; return; }

    this._ambience();
    this.s.nextBeat = now + 0.2;
    this.s.nextDrip = now + rnd(1.2, 3);
    this.s.nextCrackle = now + rnd(0.1, 0.4);
    this.s.nextMoan = now + rnd(18, 34);
    this.s.nextPhrase = now + rnd(1.5, 4);
    this.s.sectionUntil = now + rnd(50, 75);
    this.ready = true;
    this._loadSprite();
  }

  _bus(gain) {
    const g = this.ctx.createGain();
    g.gain.value = gain;
    g.connect(this.master);
    return g;
  }

  _impulse(seconds, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // sparse early reflections then a smooth tail
        const early = i < ctx.sampleRate * 0.09 && Math.random() < 0.002 ? 1 : 0;
        d[i] = ((Math.random() * 2 - 1) * Math.pow(1 - t, decay) * 0.6) + early * 0.5;
      }
    }
    return b;
  }

  _loadSprite() {
    if (this.loading || this.buf) return this.loading;
    this.loading = fetch('sfx.ogg')
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('sfx ' + r.status))))
      .then((ab) => new Promise((res, rej) => this.ctx.decodeAudioData(ab, res, rej)))
      .then((buf) => {
        this.buf = buf;
        if (this.stats_) this.stats_.sprite = buf.duration;
      })
      .catch(() => { this.buf = null; });
    return this.loading;
  }

  setMuted(m) {
    this.muted = !!m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.linearRampToValueAtTime(this.muted ? 0 : 0.9, t + 0.25);
  }

  setIntensity(v) {
    const n = clamp(v, 0, 2);
    if (n !== this.intensity) this.intensity = n;
  }

  setMusicMode(m) {
    if (m === this.mode) return;
    this.mode = m;
    if (this.ctx) this.s.nextBeat = this.ctx.currentTime + 0.1;
  }

  stats() {
    return {
      ready: this.ready, muted: this.muted, mode: this.mode, intensity: this.intensity,
      sprite: this.buf ? +this.buf.duration.toFixed(2) : 0,
      voices: this.voices, ...(this.stats_ || {})
    };
  }

  // ------------------------------------------------------------ sprite play
  _play(name, opts) {
    if (!this.ctx || this.muted) return false;
    const e = SFX[name];
    if (!e || !this.buf) { this.stats_ && this.stats_.fallbacks++; return false; }
    if (this.voices > 26) return false;
    const ctx = this.ctx;
    const o = opts || {};
    const src = ctx.createBufferSource();
    src.buffer = this.buf;
    src.playbackRate.value = clamp((o.rate || 1) * rnd(0.96, 1.04), 0.5, 2);
    const g = ctx.createGain();
    const t = ctx.currentTime + (o.delay || 0);
    const peak = clamp(o.gain == null ? 1 : o.gain, 0, 2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.05, (o.dur || e.dur) * 1.1));
    let node = g;
    if (ctx.createStereoPanner && o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = clamp(o.pan, -1, 1);
      g.connect(p);
      node = p;
    }
    src.connect(g);
    node.connect(o.bus || this.busSfx);
    if (o.send !== 0) node.connect(this.sendSfx);
    const off = clamp(e.off + (o.skip || 0), 0, Math.max(0, this.buf.duration - 0.02));
    const dur = Math.max(0.03, Math.min(o.dur || e.dur, this.buf.duration - off));
    src.start(t, off, dur);
    this.voices++;
    src.onended = () => { this.voices--; };
    this.stats_ && this.stats_.plays++;
    return true;
  }

  _synthNoise(dur, type, freq, q, gain, delay) {
    const ctx = this.ctx, t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    s.playbackRate.value = rnd(0.9, 1.1);
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q || 1;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.busSfx);
    g.connect(this.sendSfx);
    s.start(t); s.stop(t + dur + 0.05);
    return { f, g, t };
  }

  _synthTone(type, f0, f1, dur, gain, delay, bus) {
    const ctx = this.ctx, t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + Math.min(0.02, dur * 0.2));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(bus || this.busSfx);
    g.connect(this.sendSfx);
    o.start(t); o.stop(t + dur + 0.05);
    return { o, g, t };
  }

  // ------------------------------------------------------------- events
  footstep(running) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastStep < 0.16) return;
    this.lastStep = now;
    const names = ['step1', 'step2', 'step3', 'step4', 'step5', 'step6'];
    const n = names[this.stepIdx++ % names.length];
    // running steps are brighter and louder, and land with a little armour jingle
    const ok = this._play(n, {
      gain: running ? 0.9 : 0.62,
      rate: running ? rnd(1.04, 1.12) : rnd(0.94, 1.02),
      pan: rnd(-0.22, 0.22)
    });
    if (!ok) {
      this._synthNoise(0.12, 'bandpass', running ? 1500 : 1100, 1.1, running ? 0.1 : 0.07);
      this._synthTone('sine', 78, 52, 0.11, running ? 0.1 : 0.07);
    }
    if (running && Math.random() < 0.35) this._play('armor1', { gain: 0.16, rate: rnd(1.1, 1.3), pan: rnd(-0.3, 0.3) });
  }

  strike() {
    if (!this.ctx) return;
    const ok = this._play('swing' + (1 + ((Math.random() * 4) | 0)), { gain: 0.85, rate: rnd(0.92, 1.06), pan: rnd(-0.15, 0.15) });
    if (!ok) {
      const s = this._synthNoise(0.2, 'bandpass', 700, 0.9, 0.12);
      s.f.frequency.setValueAtTime(500, s.t);
      s.f.frequency.exponentialRampToValueAtTime(3200, s.t + 0.18);
    }
    // the sword moving through air has a low body under the hiss
    this._synthTone('sine', 190, 120, 0.14, 0.05, 0.01);
  }

  hit() {
    if (!this.ctx) return;
    const ok = this._play(pick(['hit1', 'hit2', 'hit3', 'flesh1']), { gain: 0.95, rate: rnd(0.95, 1.08), pan: rnd(-0.2, 0.2) });
    if (!ok) {
      this._synthTone('sine', 160, 60, 0.18, 0.3);
      this._synthNoise(0.14, 'lowpass', 900, 0.7, 0.12);
    }
    // steel edge on every third hit so a combo builds instead of repeating
    if (Math.random() < 0.34) this._play('steel1', { gain: 0.34, rate: rnd(1.15, 1.35) });
  }

  parry() {
    if (!this.ctx) return;
    this._play('steel2', { gain: 0.8, rate: rnd(0.95, 1.05) });
    this._synthTone('triangle', 2400, 1800, 0.35, 0.1, 0.01);
  }

  // The hero being hit. On a phone the thumb covers the screen, so this is the
  // only thing that says "that was you". Both weights share the same two ideas,
  // a body impact and a breath through the helm, so they read as one family and
  // not two unrelated effects. The heavy one adds the floor drop and a longer
  // ring. Neither uses the samples or the pitch band of hit() (sword into an
  // enemy) or of a creature death, so the player never mistakes their own wound
  // for damage they dealt.
  hurt(weight) {
    if (!this.ctx) return;
    const graze = weight === 'graze' || weight === 'light' || weight === 'small' || weight === 0.125;
    const t = this.ctx.currentTime;
    // A pack landing together must not push the master into clipping: six
    // heavies inside 100 ms measured a peak of 1.11 before this. The first hit
    // keeps its full weight, the ones landing on top of it come back quieter.
    const stack = this._lastHurt && t - this._lastHurt < 0.12 ? 0.6 : 1;
    this._lastHurt = t;
    if (graze) {
      this._play('heavy2', { gain: 0.45 * stack, rate: rnd(1.16, 1.26) });
      this._play('steel1', { gain: 0.16 * stack, rate: rnd(1.4, 1.55), delay: 0.012 });
      this._synthTone('sine', 150, 88, 0.16, 0.18 * stack, 0, this.busSfx);
      this._breath(0.13, 'bandpass', 900, 1.4, 0.22 * stack, 0.02);
      return;
    }
    this._play('heavy1', { gain: 0.7 * stack, rate: rnd(0.86, 0.94) });
    this._play('boom1', { gain: 0.75 * stack, rate: 0.8 });
    this._play('armor1', { gain: 0.12 * stack, rate: rnd(0.78, 0.88), delay: 0.01 });
    this._synthTone('sine', 74, 38, 0.36, 0.5 * stack, 0, this.busSfx);
    this._synthTone('triangle', 210, 120, 0.22, 0.16 * stack, 0.01, this.busSfx);
    const gasp = this._breath(0.26, 'bandpass', 760, 1.1, 0.3 * stack, 0.03);
    gasp.f.frequency.exponentialRampToValueAtTime(440, t + 0.28);
  }

  // The last two tenths before an enemy's hit lands. A player watching their
  // own thumb misses the wind-up bar; this is the same warning in the one
  // channel that does not need eyes. Short, bright, and quiet enough to sit
  // under the release that follows it.
  _tell(kind, delay) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this._lastTell && now - this._lastTell < 0.12) return;
    this._lastTell = now;
    const at = Math.max(0, delay);
    this._synthTone('triangle', 1500, 2400, 0.09, 0.12, at, this.busSfx);
    const n = this._breath(0.07, 'bandpass', 2100, 4, 0.14, at);
    n.f.frequency.exponentialRampToValueAtTime(3200, now + at + 0.07);
  }

  // ------------------------------------------------------------ creature voice
  // Three creatures, three voices, all synthesised. Nothing downloaded, nothing
  // that sounds like the same animal with the pitch moved.
  //   ghoul  — wet, mid, hungry. A rasped breath with a body under it.
  //   brute  — big and low. Chest, not throat: sub thump and a falling growl.
  //   wraith — no low end at all. Cold air and two gliding tones in the dark.
  _voiceFor(e) {
    if (!e) return 'ghoul';
    if (typeof e === 'string') return e;
    const k = (e.cfg && e.cfg.kind) || e.variant || e.kind;
    // the behaviour kind decides the voice when the game gives us one
    const byKind = { bolt: 'wraith', wraith: 'wraith', charger: 'brute', shielder: 'brute', archer: 'ghoul', ghoul: 'ghoul', brute: 'brute', splitter: 'ghoul', boss: 'brute' };
    if (k && byKind[k]) return byKind[k];
    // no kind: art.js dresses enemies by index: ['ghoul','ghoul','brute','wraith']
    const list = (typeof window !== 'undefined' && window.__enemies) || [];
    const i = list.indexOf(e);
    return ['ghoul', 'ghoul', 'brute', 'wraith'][(i < 0 ? 0 : i) % 4];
  }

  _breath(dur, type, freq, q, gain, delay) {
    const ctx = this.ctx, t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource();
    s.buffer = this.noise; s.loop = true;
    s.playbackRate.value = rnd(0.85, 1.15);
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.12, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.busSfx);
    g.connect(this.sendSfx);
    s.start(t); s.stop(t + dur + 0.05);
    return { f, g, t };
  }

  _ghoulVoice(dying) {
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = dying ? 0.85 : 0.55;
    // the wet rasp: two narrow bands, the second answering the first
    const a = this._breath(dur, 'bandpass', rnd(480, 640), 7, 0.32);
    const wob = ctx.createOscillator(); wob.frequency.value = rnd(11, 17);
    const wg = ctx.createGain(); wg.gain.value = 90;
    wob.connect(wg).connect(a.f.frequency); wob.start(t); wob.stop(t + dur + 0.1);
    this._breath(dur * 0.8, 'bandpass', rnd(1150, 1500), 9, 0.13, 0.05);
    // the throat under it
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(rnd(100, 118), t);
    o.frequency.exponentialRampToValueAtTime(dying ? 44 : 74, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.26, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(lp).connect(g).connect(this.busSfx); g.connect(this.sendSfx);
    o.start(t); o.stop(t + dur + 0.05);
    if (dying) this._play('boom1', { gain: 0.5, rate: 0.9, delay: 0.45 });
  }

  _bruteVoice(dying) {
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = dying ? 1.1 : 0.8;
    // sub thump first: you feel the brute before you hear it
    this._synthTone('sine', 84, 36, 0.3, 0.26, 0, this.busSfx);
    // two detuned saws, low and falling, through a chest filter
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(340, t);
    lp.frequency.exponentialRampToValueAtTime(160, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.3, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    lp.connect(g).connect(this.busSfx); g.connect(this.sendSfx);
    for (const f0 of [58, 61.5]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(dying ? 30 : 42, t + dur);
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05);
    }
    // a short breath so it is not pure tone
    this._breath(dur * 0.7, 'bandpass', 240, 2.4, 0.06);
    if (dying) this._play('boom1', { gain: 0.7, rate: 0.8, delay: 0.55 });
  }

  _wraithVoice(dying) {
    const ctx = this.ctx, t = ctx.currentTime;
    const dur = dying ? 1.9 : 1.25;
    // cold air: high noise, no body at all
    const air = this._breath(dur, 'highpass', 2300, 0.9, 0.17);
    // two tones gliding down, slightly out of tune with each other
    for (const [f0, f1, gn] of [[940, dying ? 360 : 540, 0.12], [1410, dying ? 500 : 700, 0.075]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.9);
      const vib = ctx.createOscillator(); vib.frequency.value = rnd(5, 7);
      const vg = ctx.createGain(); vg.gain.value = f0 * 0.012;
      vib.connect(vg).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gn, t + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.busSfx);
      g.connect(this.sendSfx);
      g.connect(this.rev);
      o.start(t); vib.start(t); o.stop(t + dur + 0.05); vib.stop(t + dur + 0.05);
    }
    // a wraith does not fall to the floor, it thins out
    if (dying) this._breath(1.4, 'highpass', 3200, 0.8, 0.1, 0.35);
  }

  // growl()/death() are called with no argument by the game loop, so when we
  // are not handed the enemy we take the one the sound belongs to: for a death,
  // the one that just died nearest the hero; for a growl, the one attacking.
  _guessVoice(what) {
    const list = (typeof window !== 'undefined' && window.__enemies) || [];
    const hero = (typeof window !== 'undefined' && window.__hero) || null;
    let best = null, bestD = 1e9;
    for (const e of list) {
      if (!e || !e.root) continue;
      if (what === 'death' ? !(e.dead > 0) : e.dead > 0) continue;
      if (what === 'growl' && e.attacking > 0) { best = e; bestD = -1; break; }
      const d = hero ? e.root.position.distanceTo(hero.root.position) : 0;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best ? this._voiceFor(best) : 'ghoul';
  }

  growl(e) {
    if (!this.ctx) return;
    const kind = e ? this._voiceFor(e) : this._guessVoice('growl');
    const cfg = e && e.cfg;
    // Crossing half health is the one moment in a boss fight that must not
    // sound like the swings around it. The game sets enraged and then calls
    // growl, so this needs no new hook from the lead.
    if (cfg && cfg.boss && e.enraged) {
      if (!this._announced) this._announced = new WeakSet();
      if (!this._announced.has(e)) { this._announced.add(e); this._bossPhase(); return; }
    }
    // The same call covers the wind-up and the swing; the game marks the swing
    // with attacking > 0, so the two can sound different without a new hook.
    if (e && (e.attacking || 0) > 0.05) return this._swingVoice(kind);
    if (kind === 'wraith') return this._wraithVoice(false);
    if (kind === 'brute') return this._bruteVoice(false);
    return this._ghoulVoice(false);
  }

  // the moment a boss decides to stop playing: everything drops an octave
  _bossPhase() {
    const ctx = this.ctx, t = ctx.currentTime;
    this._synthTone('sine', 62, 27, 0.9, 0.5, 0, this.busSfx);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(180, t);
    lp.frequency.exponentialRampToValueAtTime(1400, t + 0.7);
    lp.frequency.exponentialRampToValueAtTime(300, t + 1.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.34, t + 0.22);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    lp.connect(g).connect(this.busSfx); g.connect(this.sendSfx); g.connect(this.rev);
    for (const f0 of [49, 73.5, 98]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.5, t + 0.9);
      o.connect(lp); o.start(t); o.stop(t + 1.7);
    }
    const shriek = this._breath(0.6, 'bandpass', 2100, 4, 0.16, 0.1);
    shriek.f.frequency.exponentialRampToValueAtTime(900, t + 0.7);
    this._play('boom1', { gain: 0.8, rate: 0.75, delay: 0.02 });
  }

  // the swing itself: short, hard, and higher than the wind-up that led to it
  _swingVoice(kind) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._breath(0.34, 'bandpass', kind === 'brute' ? 620 : 980, 1.1, 0.95);
    this._synthTone('sine', kind === 'brute' ? 120 : 170, 44, 0.3, 0.8, 0, this.busSfx);
    this._synthTone('square', 330, 180, 0.2, 0.2, 0.01, this.busSfx);
  }

  death(e) {
    if (!this.ctx) return;
    const kind = e ? this._voiceFor(e) : this._guessVoice('death');
    // a splitter does not just die: it tears in half and the halves come back.
    // The game spawns them; the sound for that moment is ours, and it has to
    // land with the spawn, not with the death.
    const cfg = e && e.cfg;
    if (cfg && cfg.boss) { this._bossDeath(); return; }
    if (cfg && cfg.splitter && !cfg.small) {
      if (kind === 'brute') this._bruteVoice(true); else this._ghoulVoice(true);
      this._splitBurst();
      return;
    }
    if (kind === 'wraith') return this._wraithVoice(true);
    if (kind === 'brute') return this._bruteVoice(true);
    return this._ghoulVoice(true);
  }

  // the moment a splitter comes apart and two smaller ones leave it
  _splitBurst() {
    const ctx = this.ctx, t = ctx.currentTime + 0.12;
    const w = this._breath(0.4, 'bandpass', 560, 3.2, 0.3);
    const am = ctx.createOscillator(); am.frequency.value = 21;
    const ag = ctx.createGain(); ag.gain.value = 0.15;
    am.connect(ag).connect(w.g.gain);
    am.start(t); am.stop(t + 0.45);
    this._synthTone('sine', 150, 66, 0.34, 0.3, 0.12, this.busSfx);
    this._synthTone('triangle', 620, 940, 0.22, 0.1, 0.34, this.busSfx);
    this._synthTone('triangle', 700, 1080, 0.22, 0.09, 0.46, this.busSfx);
  }

  loot(tier) {
    if (!this.ctx) return;
    const t = tier || 'common';
    if (t === 'epic') {
      this._play('gem1', { gain: 0.85, rate: 1.0 });
      this._play('coin1', { gain: 0.5, rate: 1.22, delay: 0.05 });
      this._synthTone('triangle', 1320, 1320, 0.5, 0.1, 0.02);
      this._synthTone('triangle', 1980, 1980, 0.55, 0.07, 0.12);
    } else if (t === 'rare') {
      this._play('gem1', { gain: 0.7, rate: 0.94 });
      this._play('coin2', { gain: 0.4, rate: 1.1, delay: 0.04 });
    } else {
      this._play(pick(['coin1', 'coin2']), { gain: 0.6, rate: rnd(0.97, 1.05) });
    }
  }

  levelUp() {
    if (!this.ctx) return;
    // rising bell arpeggio on the Hijaz scale: unmistakable, and not a loot sound
    const root = 293.66;
    const steps = [0, 4, 7, 12, 16];
    steps.forEach((s, i) => {
      const f = root * Math.pow(2, s / 12);
      this._synthTone('triangle', f, f, 0.55, 0.12 - i * 0.012, i * 0.085, this.busMusic);
      this._synthTone('sine', f * 2, f * 2, 0.4, 0.04, i * 0.085, this.busMusic);
    });
  }

  boss() {    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // sub drop + a slow brass-ish swell: the room changes when the boss arrives
    this._synthTone('sine', 120, 34, 1.8, 0.3, 0, this.busMusic);
    const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 55;
    const o2 = this.ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 82.5;
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.setValueAtTime(180, t); f.frequency.linearRampToValueAtTime(900, t + 1.2);
    f.frequency.linearRampToValueAtTime(220, t + 2.4);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.busMusic);
    g.connect(this.sendMusic);
    o.start(t); o2.start(t); o.stop(t + 2.7); o2.stop(t + 2.7);
    this._play('heavy1', { gain: 0.9, rate: 0.7, delay: 0.1 });
  }

  // the title card in the film: a rise, a low hit, then air
  swell() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = ctx.createBufferSource(); n.buffer = this.noise; n.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.8;
    bp.frequency.setValueAtTime(180, t);
    bp.frequency.exponentialRampToValueAtTime(2600, t + 1.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.1, t + 1.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    n.connect(bp).connect(g).connect(this.busMusic);
    g.connect(this.sendMusic);
    n.start(t); n.stop(t + 2.7);
    this._synthTone('sine', 62, 41, 2.2, 0.24, 1.35, this.busMusic);
    this._synthTone('triangle', 293.66, 293.66, 1.6, 0.07, 1.5, this.busMusic);
    this._synthTone('triangle', 440.0, 440.0, 1.8, 0.05, 1.62, this.busMusic);
  }

  // ------------------------------------------------- telegraphs and payoffs
  // One grammar for every new enemy: a wind-up rises and gets tighter, the
  // release falls and lands. The player learns the grammar once and it works
  // for all of them; the timbre is what tells them WHICH one is about to hit.
  // windup(kind, ms) stretches to the real telegraph length the game gives it.
  // The two calls the game makes, exactly as slice.js should write them:
  //
  //   sound.windup(e.cfg && e.cfg.kind, e.windupMs);   // when the telegraph starts
  //   sound.release(e.cfg && e.cfg.kind);              // when it lands
  //
  // Both are forgiving on purpose: the kind may be a string, an enemy, or an
  // enemy's cfg; the length may be missing (700 ms default); and release() with
  // no argument answers the last wind-up, so a missing argument cannot leave a
  // telegraph hanging with no payoff.
  _kindOf(kind) {
    if (!kind) return null;
    if (typeof kind === 'string') return kind;
    const k = (kind.cfg && kind.cfg.kind) || kind.kind || kind.variant;
    return typeof k === 'string' ? k : null;
  }

  windup(kind, ms) {
    if (!this.ctx) return;
    const k = this._kindOf(kind) || 'charger';
    this._lastWindup = k;
    const d = Math.max(0.12, Math.min(4, (ms || 700) / 1000));
    // schedule the pre-hit tell so it lands 200 ms before the hit frame
    if (ms && ms > 420) this._tell(kind, d - 0.2);
    switch (k) {
      case 'shielder': return this._windShield(d);
      case 'charger': return this._windCharge(d);
      case 'archer': return this._windBow(d);
      case 'bolt': return this._windBolt(d);
      case 'splitter': return this._windSplit(d);
      case 'boss': return this._windBoss(d);
      default: return this._windCharge(d);
    }
  }

  release(kind) {
    if (!this.ctx) return;
    const k = this._kindOf(kind) || this._lastWindup || 'charger';
    switch (k) {
      case 'shielder': return this._relShield();
      case 'charger': return this._relCharge();
      case 'archer': return this._relBow();
      case 'bolt': return this._relBolt();
      case 'splitter': return this._relSplit();
      case 'boss': return this.bossPhase(1);
      default: return this._relCharge();
    }
  }

  // A wind-up must audibly RISE: a noise band sweeping up, with the gain
  // climbing the whole way. Measured on the rendered sound, the centroid has to
  // climb from the first third to the last, or the player cannot hear it coming.
  _rise(dur, type, f0, f1, q, gain) {
    const ctx = this.ctx, t = ctx.currentTime;
    const s = ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    s.playbackRate.value = rnd(0.9, 1.1);
    const f = ctx.createBiquadFilter();
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + dur * 0.92);
    g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.07);
    s.connect(f).connect(g).connect(this.busSfx);
    g.connect(this.sendSfx);
    s.start(t); s.stop(t + dur + 0.1);
    return { f, g, t };
  }

  // shielder: dull plate being turned, then the clang of a blow that does nothing
  _windShield(d) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._rise(d, 'bandpass', 520, 1900, 2.6, 0.16);
    for (const [f0, f1] of [[300, 380], [450, 570]]) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.linearRampToValueAtTime(f1, t + d);
      const trem = ctx.createOscillator(); trem.frequency.value = 7.5;
      const tg = ctx.createGain(); tg.gain.value = f0 * 0.02;
      trem.connect(tg).connect(o.frequency);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1600;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + d * 0.9);
      g.gain.linearRampToValueAtTime(0.0001, t + d + 0.07);
      o.connect(lp).connect(g).connect(this.busSfx); g.connect(this.sendSfx);
      o.start(t); trem.start(t); o.stop(t + d + 0.1); trem.stop(t + d + 0.1);
    }
  }

  _relShield() {
    const ctx = this.ctx, t = ctx.currentTime;
    this._synthTone('triangle', 210, 150, 0.32, 0.52, 0, this.busSfx);
    this._breath(0.24, 'bandpass', 900, 1.6, 0.3);
    this._synthTone('sine', 120, 62, 0.26, 0.32, 0.005, this.busSfx);
    this._play('steel2', { gain: 0.5, rate: 0.72 });
  }

  // charger: hooves getting faster and louder, under a rising rumble
  _windCharge(d) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._rise(d, 'lowpass', 140, 520, 1.1, 0.22);
    const steps = Math.max(3, Math.round(d * 7));
    let when = t;
    for (let i = 0; i < steps; i++) {
      const k = i / steps;
      const gap = d * (0.22 - 0.14 * k);
      this._drum('dum', when, 0.22 + 0.4 * k);
      when += gap;
    }
  }

  _relCharge() {
    const ctx = this.ctx, t = ctx.currentTime;
    this._synthTone('sine', 96, 34, 0.55, 0.55, 0, this.busSfx);
    const n = this._breath(0.5, 'lowpass', 520, 1.2, 0.46);
    n.f.frequency.setValueAtTime(700, t);
    n.f.frequency.exponentialRampToValueAtTime(180, t + 0.4);
    this._play('heavy1', { gain: 1.0, rate: 0.78 });
    this._breath(0.18, 'bandpass', 1800, 1.4, 0.2);
  }

  // archer: a string being drawn, then the snap and the arrow in the air
  _windBow(d) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._rise(d, 'bandpass', 700, 2100, 5, 0.36);
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(160, t);
    o.frequency.linearRampToValueAtTime(250, t + d);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.04, t + d * 0.9);
    g.gain.linearRampToValueAtTime(0.0001, t + d + 0.05);
    o.connect(lp).connect(g).connect(this.busSfx);
    o.start(t); o.stop(t + d + 0.08);
  }

  _relBow() {
    const ctx = this.ctx, t = ctx.currentTime;
    // string snap
    this._synthTone('triangle', 1240, 880, 0.1, 0.42, 0, this.busSfx);
    this._breath(0.09, 'highpass', 2600, 0.9, 0.18);
    // the arrow going away
    const a = this._breath(0.3, 'bandpass', 900, 2.2, 0.2, 0.02);
    a.f.frequency.setValueAtTime(700, t + 0.02);
    a.f.frequency.exponentialRampToValueAtTime(2600, t + 0.28);
  }

  // wraith bolt: cold, inharmonic, and it rises the whole way it charges
  _windBolt(d) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._rise(d, 'highpass', 1600, 4200, 0.9, 0.11);
    for (const [f0, f1] of [[620, 760], [931, 1140], [1421, 1740]]) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f0, t);
      o.frequency.linearRampToValueAtTime(f1, t + d);
      const vib = ctx.createOscillator(); vib.frequency.value = 6.2;
      const vg = ctx.createGain(); vg.gain.value = f0 * 0.01;
      vib.connect(vg).connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.04, t + d * 0.9);
      g.gain.linearRampToValueAtTime(0.0001, t + d + 0.08);
      o.connect(g).connect(this.busSfx);
      g.connect(this.sendSfx); g.connect(this.rev);
      o.start(t); vib.start(t); o.stop(t + d + 0.1); vib.stop(t + d + 0.1);
    }
  }

  _relBolt() {
    const ctx = this.ctx, t = ctx.currentTime;
    const w = this._breath(0.4, 'highpass', 2400, 1.1, 0.27);
    w.f.frequency.setValueAtTime(4200, t);
    w.f.frequency.exponentialRampToValueAtTime(1400, t + 0.36);
    this._synthTone('sine', 1180, 420, 0.35, 0.2, 0, this.busSfx);
  }

  // splitter: it tears in half and the halves are smaller, higher, quicker
  _windSplit(d) {
    this._rise(d, 'bandpass', 380, 1200, 4, 0.46);
    this._rise(d, 'bandpass', 900, 2600, 8, 0.24);
  }

  _relSplit() {
    const ctx = this.ctx, t = ctx.currentTime;
    const w = this._breath(0.35, 'bandpass', 560, 3.5, 0.26);
    const am = ctx.createOscillator(); am.frequency.value = 23;
    const ag = ctx.createGain(); ag.gain.value = 0.14;
    am.connect(ag).connect(w.g.gain);
    am.start(t); am.stop(t + 0.4);
    this._synthTone('sine', 150, 70, 0.3, 0.26, 0, this.busSfx);
    // two smaller voices leaving in opposite directions
    this._ghoulVoice(false);
    setTimeout(() => { try { this._ghoulVoice(false); } catch (e) {} }, 110);
  }

  // boss: the room itself winding up, low and wide
  _windBoss(d) {
    const ctx = this.ctx, t = ctx.currentTime;
    this._rise(d, 'lowpass', 90, 300, 1.2, 0.36);
    this._rise(d, 'highpass', 1800, 5200, 0.8, 0.1);
    // the floor under it: a final fight has to be felt before it is heard
    this._rise(d, 'lowpass', 38, 96, 1.4, 0.5);
    this._synthTone('sine', 34, 52, d * 0.95, 0.34, 0, this.busSfx);
    this._synthTone('sawtooth', 40, 58, d, 0.19, 0, this.busMusic);
  }

  // the boss dies: longer, lower and emptier than any other death, because it
  // is the last thing that happens in the run
  _bossDeath() {
    const ctx = this.ctx, t = ctx.currentTime;
    this._bruteVoice(true);
    // the ground going out from under the room
    this._synthTone('sine', 58, 19, 2.4, 0.62, 0.15, this.busSfx);
    this._synthTone('sawtooth', 44, 16, 1.8, 0.3, 0.2, this.busSfx);
    const fall = this._breath(1.6, 'bandpass', 900, 1.1, 0.3, 0.25);
    fall.f.frequency.exponentialRampToValueAtTime(180, t + 1.7);
    this._play('heavy2', { gain: 0.9, rate: 0.72, delay: 0.35 });
    this._play('boom1', { gain: 1.0, rate: 0.62, delay: 0.5 });
    // the thing the fight was about, held far back and left ringing
    for (const [f, g] of [[146.8, 0.1], [174.6, 0.075], [220, 0.05]]) {
      this._synthTone('triangle', f, f * 0.985, 4.2, g, 0.6, this.busMusic);
    }
    this._drum('dum', t + 1.5, 0.9);
    this._watchForRunEnd();
  }

  // The run is over when the boss is down and nothing else is standing. The
  // game has no end-of-run state to call, so this reads the enemy list. If
  // enemies respawn, it simply never fires and nothing is lost.
  _watchForRunEnd() {
    if (this._runEnded || this._watching) return;
    this._watching = true;
    let tries = 0;
    const tick = () => {
      tries++;
      const list = (typeof window !== 'undefined' && window.__enemies) || [];
      const standing = list.filter(e => e && !(e.dead > 0) && !(e.hp <= 0)).length;
      if (standing === 0) { this._watching = false; this._runEnd(); return; }
      if (tries > 12) { this._watching = false; return; }
      setTimeout(tick, 500);
    };
    setTimeout(tick, 1600);
  }

  // what finishing something sounds like: a hijaz cadence that rises and lands,
  // on the same pluck as the score, with the fight pushed back for it
  // Safe for the game to call more than once: a repeat inside eight seconds is
  // ignored, so a cleared state that fires on a loop does not stack cadences,
  // and a cue that already played stops the watchdog from playing it again.
  victory() {
    if (!this.ctx) return;
    this._runEnd();
  }

  _runEnd() {
    if (!this.ctx) return;
    const now0 = this.ctx.currentTime;
    if (this._lastCue && now0 - this._lastCue < 8) return;
    this._lastCue = now0;
    this._runEnded = true;
    // The room clears in the same frame the boss dies, so without this hold the
    // ending starts before he has finished falling and the death lands on the
    // cadence's first bar. The order has to be: he hits the floor, then the
    // ending answers him. HOLD is that gap, and it is measured from the call.
    const HOLD = 1.3;
    const ctx = this.ctx, t = ctx.currentTime + HOLD;
    // stop the score from writing over the ending; the fight is over, so the
    // melody has to get out of the way rather than play through it
    this._quietUntil = t + 9;
    const root = 146.83;                       // D3, the same root as the score
    const steps = [0, 4, 5, 7, 8, 11, 12];     // hijaz, up to the octave
    steps.forEach((st, i) => {
      this._pluck(root * Math.pow(2, st / 12) * (i > 4 ? 2 : 1), t + 0.5 + i * 0.42, 0.5 + i * 0.03, 0.5);
    });
    [root * 2, root * 2 * Math.pow(2, 7 / 12), root * 3].forEach((f, i) => {
      this._pluck(f, t + 3.65 + i * 0.03, 0.55, 0.35);
    });
    this._synthTone('sine', root / 2, root / 2, 8, 0.22, 0.3 + HOLD, this.busMusic);
    this._play('gem1', { gain: 0.5, rate: 1.0, delay: 3.6 + HOLD });
    this._play('coin1', { gain: 0.4, rate: 1.12, delay: 3.78 + HOLD });
  }

  bossPhase(n) {
    if (!this.ctx) return;
    const phase = Math.max(1, Math.min(3, n || 1));
    if (phase === 1) { this.boss(); return; }
    const ctx = this.ctx, t = ctx.currentTime;
    if (phase === 2) {
      // a minor second against the root: the same creature, no longer in tune
      for (const [f, gn] of [[58, 0.16], [61.5, 0.13], [87, 0.09]]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * 0.82, t + 1.9);
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(gn, t + 0.18);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 2.1);
        o.connect(lp).connect(g).connect(this.busMusic); g.connect(this.sendMusic);
        o.start(t); o.stop(t + 2.2);
      }
      this._drum('dum', t + 0.1, 1.1);
      this._drum('dum', t + 0.42, 0.9);
      // armour scraping as it turns: the phase change has to be audible on its own
      this._rise(0.7, 'bandpass', 2200, 5400, 6, 0.16);
      return;
    }
    // phase 3: a rising cluster over a heartbeat, the most pressure in the game
    for (let i = 0; i < 4; i++) {
      const f = 220 * Math.pow(2, i / 12) * (i % 2 ? 1.5 : 1);
      const o = ctx.createOscillator(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(f * 0.5, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 1.6);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f * 1.4; bp.Q.value = 3;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 1.2);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
      o.connect(bp).connect(g).connect(this.busMusic); g.connect(this.sendMusic);
      o.start(t); o.stop(t + 2.4);
    }
    this._drum('dum', t + 0.05, 1.2);
    this._drum('dum', t + 0.34, 1.0);
    this._drum('dum', t + 0.63, 1.2);
    // and a high cluster on top: the last phase should not sound like the first
    for (const f of [880, 1245, 1660]) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(f * 0.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 1.5);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.05, t + 1.1);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
      o.connect(g).connect(this.busMusic); g.connect(this.sendMusic);
      o.start(t); o.stop(t + 2.3);
    }
    this._rise(1.3, 'highpass', 2400, 6200, 0.8, 0.1);
  }

  // Kept for the systems team's existing pickup calls: sound.pluck(880, 0.06)
  // is now a real coin chime instead of the old placeholder string.
  pluck(freq, gain = 0.08) {
    if (!this.ctx) return;
    const f = Math.max(140, Math.min(3200, freq || 880));
    const g = Math.min(0.22, gain * 2.4);
    this._synthTone('triangle', f, f, 0.40, g, 0, this.busSfx);
    this._synthTone('sine', f * 2, f * 2, 0.26, g * 0.45, 0.008, this.busSfx);
    if (Math.random() < 0.55) this._synthTone('sine', f * 3.01, f * 3.01, 0.18, g * 0.22, 0.016, this.busSfx);
  }

  ui() {
    if (!this.ctx) return;
    this._play(pick(['ui1', 'ui2']), { gain: 0.35, rate: rnd(0.98, 1.06) });
  }

  door() {
    if (!this.ctx) return;
    const ok = this._play('door1', { gain: 0.7, rate: rnd(0.95, 1.02) });
    if (!ok) this._synthNoise(0.7, 'lowpass', 500, 0.8, 0.12);
  }

  // ---------------------------------------------------------- ambience
  _ambience() {
    const ctx = this.ctx, t = ctx.currentTime;
    // cave rumble: very low noise, breathing slowly
    const rum = ctx.createBufferSource();
    rum.buffer = this.noise; rum.loop = true;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 92; lp.Q.value = 0.7;
    const g = ctx.createGain(); g.gain.value = 0.13;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.031;
    const lg = ctx.createGain(); lg.gain.value = 0.05;
    lfo.connect(lg).connect(g.gain);
    rum.connect(lp).connect(g).connect(this.busAmb);
    g.connect(this.sendAmb);
    rum.start(t); lfo.start(t);

    // drone: root + fifth, retuned at every section
    this.drone = ctx.createGain();
    this.drone.gain.value = 0.0;
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 420; dlp.Q.value = 0.6;
    this.droneLP = dlp;
    this.drone.connect(dlp).connect(this.busMusic);
    dlp.connect(this.sendMusic);
    this.droneOscs = [0, 1, 2].map((i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = 73.42;
      const og = ctx.createGain(); og.gain.value = i === 2 ? 0.1 : 0.24;
      o.connect(og).connect(this.drone);
      o.start(t);
      return o;
    });
    this.drone.gain.linearRampToValueAtTime(0.3, t + 4);
    this._retune(ROOTS[0]);
  }

  _retune(root) {
    if (!this.ctx || !this.droneOscs) return;
    const t = this.ctx.currentTime;
    const f = [root / 2, root * 0.75, root * 1.5];
    this.droneOscs.forEach((o, i) => {
      o.frequency.cancelScheduledValues(t);
      o.frequency.setValueAtTime(o.frequency.value, t);
      o.frequency.linearRampToValueAtTime(f[i], t + 2.2);
    });
  }

  // Karplus-Strong string: an oud in the dark, generated not downloaded
  _pluck(freq, when, gain, bright) {
    const ctx = this.ctx, sr = ctx.sampleRate;
    const N = Math.max(2, Math.round(sr / freq));
    const len = Math.min(Math.floor(sr * 1.5), Math.floor(sr * 1.4));
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const line = new Float32Array(N);
    for (let i = 0; i < N; i++) line[i] = Math.random() * 2 - 1;
    const damp = bright ? 0.994 : 0.990;
    let idx = 0;
    for (let i = 0; i < len; i++) {
      const cur = line[idx];
      const nxt = line[(idx + 1) % N];
      line[idx] = (cur + nxt) * 0.5 * damp;
      d[i] = cur * 0.7;
      idx = (idx + 1) % N;
    }
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = gain;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = bright ? 3600 : 2200;
    src.connect(lp).connect(g).connect(this.busMusic);
    g.connect(this.sendMusic);
    src.start(when);
  }

  _drum(kind, when, gain) {
    const ctx = this.ctx, t = when;
    if (kind === 'dum') {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(104, t);
      o.frequency.exponentialRampToValueAtTime(48, t + 0.18);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.5 * gain, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
      o.connect(g).connect(this.busMusic); g.connect(this.sendMusic);
      o.start(t); o.stop(t + 0.4);
      const n = ctx.createBufferSource(); n.buffer = this.noise;
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.09 * gain, t);
      ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      n.connect(f).connect(ng).connect(this.busMusic);
      n.start(t); n.stop(t + 0.06);
    } else {
      const n = ctx.createBufferSource(); n.buffer = this.noise;
      n.playbackRate.value = rnd(0.9, 1.1);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.frequency.value = kind === 'riq' ? 5200 : 2400; f.Q.value = kind === 'riq' ? 1.4 : 2.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime((kind === 'riq' ? 0.06 : 0.12) * gain, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (kind === 'riq' ? 0.16 : 0.09));
      n.connect(f).connect(g).connect(this.busMusic);
      g.connect(this.sendMusic);
      n.start(t); n.stop(t + 0.2);
    }
  }

  _drip(when, gain) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine';
    const f = rnd(700, 1500);
    o.frequency.setValueAtTime(f, when);
    o.frequency.exponentialRampToValueAtTime(f * 0.55, when + 0.09);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.05 * gain, when + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.12);
    o.connect(g).connect(this.busAmb); g.connect(this.sendAmb);
    o.start(when); o.stop(when + 0.15);
  }

  _crackle(when, gain) {
    const ctx = this.ctx;
    const n = ctx.createBufferSource(); n.buffer = this.noise;
    n.playbackRate.value = rnd(0.8, 1.4);
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = rnd(1800, 4200); f.Q.value = 1.1;
    const g = ctx.createGain();
    const d = rnd(0.02, 0.06);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.028 * gain, when + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, when + d);
    n.connect(f).connect(g).connect(this.busAmb);
    n.start(when); n.stop(when + d + 0.02);
  }

  _moan(when) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(rnd(58, 74), when);
    o.frequency.linearRampToValueAtTime(rnd(44, 60), when + 2.4);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; f.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(0.035, when + 0.9);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 2.6);
    o.connect(f).connect(g).connect(this.busAmb);
    g.connect(this.sendAmb);
    o.start(when); o.stop(when + 2.7);
  }

  // ------------------------------------------------------------- score
  // Called every frame. Schedules a fraction of a second ahead, so the music
  // never stutters with the frame rate, and never repeats bar-for-bar.
  tick() {
    if (!this.ready || this.muted) return;
    const ctx = this.ctx, now = ctx.currentTime, s = this.s;
    if (this.mode === 'off') return;
    if (this._quietUntil && now < this._quietUntil) { s.nextBeat = Math.max(s.nextBeat, this._quietUntil); return; }

    const combat = this.mode === 'boss' ? 2 : this.mode === 'combat' ? 1 : this.intensity;
    const beatLen = this.mode === 'cinematic' ? 1.35 : combat >= 2 ? 0.42 : combat >= 1 ? 0.5 : 0.74;

    // new section: new root, new breath in the melody
    if (now > s.sectionUntil) {
      s.sectionUntil = now + rnd(46, 78);
      s.root = (s.root + 1 + ((Math.random() * 3) | 0)) % ROOTS.length;
      this._retune(ROOTS[s.root]);
      s.nextPhrase = now + rnd(0.6, 2.4);
      if (this.droneLP) {
        this.droneLP.frequency.cancelScheduledValues(now);
        this.droneLP.frequency.setValueAtTime(this.droneLP.frequency.value, now);
        this.droneLP.frequency.linearRampToValueAtTime(rnd(300, 620), now + 6);
      }
    }

    // pulse
    while (s.nextBeat < now + 0.35) {
      const b = s.beat++;
      const at = s.nextBeat;
      if (combat >= 1) {
        if (b % 4 === 0 || b % 4 === 2) this._drum('dum', at, combat >= 2 ? 1.15 : 0.9);
        if (b % 4 === 1 || b % 4 === 3) this._drum('tak', at, 0.8);
        if (combat >= 2 && b % 2 === 1) this._drum('riq', at + beatLen * 0.5, 0.7);
      } else if (this.mode === 'cinematic') {
        if (b % 4 === 0) this._drum('dum', at, 0.7);
      } else if (b % 8 === 0) {
        this._drum('dum', at, 0.55);
      } else if (b % 8 === 5 && Math.random() < 0.4) {
        this._drum('tak', at, 0.35);
      }
      s.nextBeat += beatLen * (combat >= 1 ? 1 : rnd(0.96, 1.06));
    }

    // melody: short phrases with silence between them, so nothing loops
    if (now > s.nextPhrase - 0.3) {
      const scale = this.mode === 'menu' ? SCALE_NAHAWAND : SCALE_HIJAZ;
      const rootHz = ROOTS[s.root];
      let deg = pick([0, 0, 4, 5, 7]);
      const notes = 3 + ((Math.random() * 5) | 0);
      let t = Math.max(s.nextPhrase, now + 0.05);
      for (let i = 0; i < notes; i++) {
        deg = clamp(deg + pick([-2, -1, -1, 0, 1, 1, 2, 3]), -3, 11);
        const oct = Math.floor(deg / 7), idx = ((deg % 7) + 7) % 7;
        const hz = rootHz * Math.pow(2, (scale[idx] + 12 * oct) / 12) * (Math.random() < 0.18 ? 2 : 1);
        const vel = (0.22 + Math.random() * 0.12) * (combat >= 1 ? 0.8 : 1);
        this._pluck(hz, t, vel, combat >= 1);
        if (Math.random() < 0.16) this._pluck(hz * 1.5, t + 0.02, vel * 0.4, false);
        t += rnd(0.26, 0.62) * (combat >= 1 ? 0.8 : 1);
      }
      s.nextPhrase = t + rnd(2.6, 7.5) * (combat >= 1 ? 0.55 : 1);
    }

    // dungeon air: drips, torch crackle, the occasional thing moving far away
    while (s.nextDrip < now + 0.3) { this._drip(s.nextDrip, 1); s.nextDrip = s.nextDrip + rnd(1.6, 5.5); }
    while (s.nextCrackle < now + 0.3) { this._crackle(s.nextCrackle, rnd(0.5, 1.1)); s.nextCrackle = s.nextCrackle + rnd(0.05, 0.35); }
    while (s.nextMoan < now + 0.3) { this._moan(s.nextMoan); s.nextMoan = s.nextMoan + rnd(24, 55); }
  }
}
