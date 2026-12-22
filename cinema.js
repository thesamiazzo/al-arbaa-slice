// Al-Arbaa — opening cinematic and the short story beats that carry into play.
// Owner: audio/cinematics team.
//
// The intro is not a video. It runs on the live scene: it takes the camera,
// holds the enemies still, and walks the player through four shots and four
// lines of story, then hands the camera back exactly where the game wants it.
// Cost: this file, no bytes of media. Skippable at every moment.
//
// Wiring in slice.js (three lines):
//   import { Cinema } from './cinema.js';
//   Cinema.attach({ camera: nt, hero: iA, enemies: bi, audio: ht, onFinish: $a });
//   ...in the loop, replace the camera block guard:  if (Cinema.camera(A)) {} else if (iA) { ... }
//
// Cinema.camera(dt) returns true while it owns the camera.
// Cinema.frozen is true while enemies must hold still (Cinema sets stun itself,
// so the enemy loop needs no patch).

const STORE_KEY = 'arbaa.intro.seen.v1';

const LINES = [
  { at: 1.2, until: 7.6, text: 'في كهفٍ لا يعرفُ الشمس،' },
  { at: 8.4, until: 14.2, text: 'حيثُ ينامُ الحجرُ على ذهبٍ قديم،' },
  { at: 15.0, until: 21.2, text: 'وقفَ فارسٌ واحدٌ بين الظلامِ وبين الناس.' },
  { at: 22.0, until: 27.4, text: 'سيفُه من ذهب، واسمُه آخرُ الأربعة.' }
];

const TITLE_AT = 28.2;
const END_AT = 33.4;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

const CSS = `
.cine-root{position:fixed;inset:0;z-index:40;pointer-events:none;
  font-family:system-ui,-apple-system,"Segoe UI",Tahoma,"Noto Kufi Arabic",sans-serif}
.cine-root.gate{pointer-events:auto;background:#050a08}
.cine-bars{position:absolute;inset:0;pointer-events:none}
.cine-bars i{position:absolute;left:0;right:0;height:0;background:#000;transition:height .9s ease}
.cine-bars i.top{top:0}.cine-bars i.bot{bottom:0}
.cine-root.on .cine-bars i{height:9vh}
.cine-line{position:absolute;left:0;right:0;bottom:16vh;text-align:center;padding:0 8vw;
  color:#f4e7c8;font-size:clamp(17px,4.6vw,26px);line-height:1.75;letter-spacing:.2px;
  text-shadow:0 2px 18px rgba(0,0,0,.95),0 0 40px rgba(0,0,0,.8);
  opacity:0;transition:opacity .7s ease;direction:rtl}
.cine-line.on{opacity:1}
.cine-title{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:10px;opacity:0;transition:opacity 1.1s ease;direction:rtl}
.cine-title.on{opacity:1}
.cine-title b{font-size:clamp(34px,11vw,64px);color:#f0d089;letter-spacing:2px;
  text-shadow:0 0 30px rgba(240,208,137,.45),0 4px 20px #000}
.cine-title span{font-size:clamp(12px,3.4vw,16px);color:#c9b98f;letter-spacing:4px}
.cine-skip{position:absolute;top:calc(9vh + 12px);left:14px;pointer-events:auto;
  padding:8px 14px;border-radius:20px;border:1px solid rgba(230,240,220,.28);
  background:rgba(6,18,14,.5);color:#dfe9dc;font-size:13px;backdrop-filter:blur(4px)}
.cine-gate{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:18px;direction:rtl;text-align:center;padding:0 8vw}
.cine-gate h1{margin:0;font-size:clamp(38px,12vw,72px);color:#efd08a;letter-spacing:3px;
  text-shadow:0 0 34px rgba(239,208,138,.35),0 6px 26px #000}
.cine-gate p{margin:0;color:#b9c7ba;font-size:clamp(13px,3.6vw,17px);line-height:1.8;max-width:32ch}
.cine-gate button{margin-top:6px;pointer-events:auto;padding:13px 34px;border-radius:30px;
  border:1px solid #e9cd8b;background:linear-gradient(180deg,#f7e3ab,#c79a3c);color:#2b1c05;
  font-weight:800;font-size:16px;box-shadow:0 10px 30px rgba(0,0,0,.5)}
.cine-embers{position:absolute;inset:0;pointer-events:none}
.beat{position:absolute;left:0;right:0;top:12vh;display:flex;justify-content:center;pointer-events:none;z-index:6}
.beat div{direction:rtl;max-width:80vw;padding:9px 16px;border-radius:14px;
  background:linear-gradient(180deg,rgba(8,20,15,.82),rgba(8,20,15,.62));
  border:1px solid rgba(217,180,90,.35);color:#f2e6c8;font-size:clamp(13px,3.7vw,16px);
  line-height:1.7;text-shadow:0 2px 10px #000;opacity:0;transform:translateY(-8px);
  transition:opacity .5s ease,transform .5s ease}
.beat div.on{opacity:1;transform:none}
body.cine-hud-hidden .hud{opacity:0;transition:opacity .6s ease}
body.cine-hud-hidden #app{opacity:0;pointer-events:none;transition:opacity .6s ease}
`;

export const Cinema = {
  attached: false,
  active: false,
  frozen: false,
  t: 0,
  root: null,
  _raf: 0,
  _last: 0,
  _gateResolve: null,

  attach(opts) {
    if (this.attached) return this;
    this.attached = true;
    this.o = opts || {};
    this.audio = this.o.audio || this.o.sound || null;
    if (typeof document === 'undefined') return this;

    const style = el('style', null, CSS);
    document.head.appendChild(style);

    // never interrupt an automated screenshot run
    const q = (typeof location !== 'undefined' && location.search) || '';
    if (q.indexOf('auto=1') >= 0 || q.indexOf('nointro=1') >= 0) return this;

    this._buildGate();
    return this;
  },

  // ---------------------------------------------------------------- gate
  _buildGate() {
    const root = el('div', 'cine-root gate');
    const gate = el('div', 'cine-gate');
    gate.appendChild(el('h1', null, 'الأربعة'));
    gate.appendChild(el('p', null, 'الفارس الذهبي · كهف الظلام الأول'));
    const btn = el('button', null, 'شاهد القصة');
    const skip = el('button', 'cine-skip', 'تخطّي');
    gate.appendChild(btn);
    gate.appendChild(skip);
    root.appendChild(gate);
    root.appendChild(this._embers(60));
    document.body.appendChild(root);
    this.root = root;

    const begin = (playIntro) => {
      if (this._gateDone) return;
      this._gateDone = true;
      try { if (this.audio) { this.audio.init(); this.audio.setMusicMode('menu'); } } catch (e) {}
      root.classList.remove('gate');
      const g = root.querySelector('.cine-gate');
      if (g) g.remove();
      if (playIntro) this._run();
      else this._finish(true);
    };
    btn.addEventListener('click', (e) => { e.stopPropagation(); begin(true); });
    skip.addEventListener('click', (e) => { e.stopPropagation(); begin(false); });
  },

  _embers(n) {
    const cv = el('canvas', 'cine-embers');
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const fit = () => {
      cv.width = Math.floor(window.innerWidth * dpr);
      cv.height = Math.floor(window.innerHeight * dpr);
    };
    fit();
    const ctx = cv.getContext('2d');
    const ps = [];
    for (let i = 0; i < n; i++) {
      ps.push({
        x: Math.random(), y: Math.random(), r: 0.6 + Math.random() * 1.9,
        vy: 0.012 + Math.random() * 0.03, vx: (Math.random() - 0.5) * 0.01,
        a: 0.18 + Math.random() * 0.5, ph: Math.random() * 6.28
      });
    }
    let t0 = performance.now();
    const draw = () => {
      const w = cv.width, h = cv.height;
      ctx.clearRect(0, 0, w, h);
      const t = (performance.now() - t0) / 1000;
      for (const p of ps) {
        p.y -= p.vy / 60; p.x += (p.vx + Math.sin(t * 0.6 + p.ph) * 0.0006) / 60;
        if (p.y < -0.05) { p.y = 1.05; p.x = Math.random(); }
        const a = p.a * (0.55 + 0.45 * Math.sin(t * 2 + p.ph));
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, p.r * dpr, 0, 6.2832);
        ctx.fillStyle = `rgba(255,${170 + ((p.ph * 40) % 60) | 0},90,${a})`;
        ctx.fill();
      }
      this._emberRaf = requestAnimationFrame(draw);
    };
    draw();
    return cv;
  },

  // -------------------------------------------------------------- the film
  _run() {
    this.active = true;
    this.t = 0;
    this.frozen = true;
    this._t0 = performance.now();
    this._last = performance.now();
    document.body.classList.add('cine-hud-hidden');
    this.root.classList.add('on');

    this.line = el('div', 'cine-line');
    this.title = el('div', 'cine-title', '<b>الأربعة</b><span>الفارس الذهبي</span>');
    this.bars = el('div', 'cine-bars', '<i class="top"></i><i class="bot"></i>');
    this.skipBtn = el('button', 'cine-skip', 'تخطّي');
    this.skipBtn.addEventListener('click', (e) => { e.stopPropagation(); this._finish(); });
    // the loading screen has done its job; the film plays over the live scene
    const ov = document.getElementById('overlay');
    if (ov) { ov.style.transition = 'opacity .5s ease'; ov.style.opacity = '0'; ov.style.pointerEvents = 'none'; }
    this.root.appendChild(this.bars);
    this.root.appendChild(this.line);
    this.root.appendChild(this.title);
    this.root.appendChild(this.skipBtn);
    this.root.style.pointerEvents = 'auto';
    this.root.addEventListener('click', () => { if (this.t > 2.2) this._finish(); });

    const h = this.o.hero;
    if (h && h.root) {
      // a beat of the hero's own idle before the camera settles on him
      h.root.visible = true;
    }
    // the room is empty while the story is being told: the enemies appear when it ends
    if (this.o.enemies) for (const e of this.o.enemies) if (e && e.root) e.root.visible = false;
    this._tick = this._tick.bind(this);
    if (this.audio && this.audio.setMusicMode) {
      try { this.audio.setMusicMode('cinematic'); } catch (e) {}
    }
    this._raf = requestAnimationFrame(this._tick);
  },

  _tick(now) {
    if (!this.active) return;
    // wall clock, not accumulated frames: a slow phone must not stretch the film
    this.t = (now - this._t0) / 1000;
    this._last = now;

    // hold the enemies where they stand and keep them out of the film's shots
    if (this.frozen && this.o.enemies) {
      for (const e of this.o.enemies) {
        if (!e) continue;
        if (e.dead <= 0) e.stun = Math.max(e.stun || 0, 0.4);
        if (e.root && e.root.visible) e.root.visible = false;
      }
    }

    const t = this.t;
    let cur = null;
    for (const L of LINES) if (t >= L.at && t <= L.until) cur = L;
    if (cur && this.line.textContent !== cur.text) {
      this.line.textContent = cur.text;
      this.line.classList.add('on');
    } else if (!cur) {
      this.line.classList.remove('on');
    }
    if (t >= TITLE_AT && t < END_AT) this.title.classList.add('on');
    else this.title.classList.remove('on');
    if (!this._swelled && t >= TITLE_AT) {
      this._swelled = true;
      if (this.audio && this.audio.swell) { try { this.audio.swell(); } catch (e) {} }
    }

    if (t >= END_AT) { this._finish(); return; }
    this._raf = requestAnimationFrame(this._tick);
  },

  // --------------------------------------------------------------- camera
  // Returns true while the intro owns the camera.
  camera(dt) {
    if (!this.active) return false;
    // the game only ticks sound once it has started; during the film we drive it
    if (this.audio && this.audio.tick) { try { this.audio.tick(); } catch (e) {} }
    const cam = this.o.camera, h = this.o.hero;
    if (!cam || !h || !h.root) return false;
    const p = h.root.position;
    const t = this.t;

    // four shots, cross-faded by time; each one looks at a different part of him
    const shotA = { pos: [p.x + 1.2, 15.5, p.z + 12.0], look: [p.x, 1.4, p.z], fov: 52 };
    const shotB = { pos: [p.x + 6.0, 9.2, p.z + 9.6], look: [p.x, 1.6, p.z], fov: 48 };
    const shotC = { pos: [p.x - 5.4, 3.1, p.z - 5.2], look: [p.x, 1.5, p.z], fov: 46 };
    const shotD = { pos: [p.x - 2.6, 1.45, p.z - 3.4], look: [p.x, 1.42, p.z], fov: 42 };
    const shotE = { pos: [p.x + 4.89, 7.09, p.z + 6.85], look: [p.x - 1.10, 1.5, p.z - 1.55], fov: 50 };

    const seg = [
      [0, 7.0, shotA, shotB],
      [7.0, 15.0, shotB, shotC],
      [15.0, 22.0, shotC, shotD],
      [22.0, 27.5, shotD, shotC],
      [27.5, END_AT, shotC, shotE]
    ];
    let s = seg[seg.length - 1];
    for (const x of seg) if (t >= x[0] && t < x[1]) { s = x; break; }
    const k = ease(clamp01((t - s[0]) / Math.max(0.001, s[1] - s[0])));
    const from = s[2], to = s[3];
    cam.position.set(
      lerp(from.pos[0], to.pos[0], k),
      lerp(from.pos[1], to.pos[1], k),
      lerp(from.pos[2], to.pos[2], k)
    );
    cam.lookAt(
      lerp(from.look[0], to.look[0], k),
      lerp(from.look[1], to.look[1], k),
      lerp(from.look[2], to.look[2], k)
    );
    if (cam.fov !== undefined) {
      // at the low shot he turns and faces us: the only bit of acting in the film
      if (t >= 16.5 && t <= 21.0 && h.yaw !== undefined) {
        const want = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
        const kk = ease(clamp01((t - 16.5) / 4.0));
        if (this._yaw0 === undefined) this._yaw0 = h.yaw;
        let d = want - this._yaw0;
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        h.yaw = this._yaw0 + d * kk;
      }
      const f = lerp(from.fov, to.fov, k);
      if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; if (cam.updateProjectionMatrix) cam.updateProjectionMatrix(); }
    }
    return true;
  },

  // ---------------------------------------------------------------- finish
  _finish(silent) {
    if (!this.active && !silent) { /* skip pressed before start */ }
    if (this._done) return;
    this._done = true;
    this.active = false;
    cancelAnimationFrame(this._raf);
    if (this._emberRaf) cancelAnimationFrame(this._emberRaf);
    document.body.classList.remove('cine-hud-hidden');
    if (this.root) {
      this.root.style.transition = 'opacity .5s ease';
      this.root.style.opacity = '0';
      setTimeout(() => { try { this.root.remove(); } catch (e) {} }, 560);
    }
    try { localStorage.setItem(STORE_KEY, '1'); } catch (e) {}
    try { if (this.audio) this.audio.setMusicMode('explore'); } catch (e) {}
    this._watch();
    // hand the camera back on the next frame so the game's own lerp starts clean
    setTimeout(() => {
      this.frozen = false;
      if (this.o.enemies) {
        for (const e of this.o.enemies) if (e && e.root) e.root.visible = e.dead > 0 ? false : true;
      }
      if (this.o.onFinish) { try { this.o.onFinish(); } catch (e) { console.error(e); } }
    }, 60);
  },

  // -------------------------------------------------------- story in play
  // The story does not stop when the film does. These beats read the live game
  // state, so they keep working when the systems team adds rooms and enemies.
  _watch() {
    if (this._watcher || typeof window === 'undefined') return;
    const st = { kills: 0, sawDead: new Set(), lowAt: 0, cleared: false, deathAt: 0 };
    if (typeof window !== 'undefined') window.__storyDebug = st;
    this._watcher = setInterval(() => {
      const hero = window.__hero, enemies = window.__enemies;
      if (!hero) return;
      if (enemies) {
        let deadNow = 0;
        for (const e of enemies) {
          if (!e) continue;
          if (e.dead > 0) {
            deadNow++;
            if (!st.sawDead.has(e)) {
              st.sawDead.add(e);
              st.kills++;
              if (st.kills === 1) this.beat('أوّلُ دمٍ في الكهف. البابُ الآن مفتوح.');
              if (this.audio && this.audio.setIntensity) this.audio.setIntensity(0);
            }
          }
        }
        if (deadNow >= enemies.length && !st.cleared && enemies.length) {
          st.cleared = true;
          this.beat('صمتَ الكهف. لكنّه لا ينام طويلاً.', 5000);
        }
        if (deadNow === 0) st.cleared = false;
        const live = enemies.filter((e) => e && e.dead <= 0).length;
        if (this.audio && this.audio.setIntensity) this.audio.setIntensity(live > 0 ? 1 : 0);
        if (this.audio && this.audio.setMusicMode) this.audio.setMusicMode(live > 0 ? 'combat' : 'explore');
      }
      const pct = hero.maxHp ? hero.hp / hero.maxHp : 1;
      const now = Date.now();
      if (pct <= 0 && now - st.deathAt > 9000) {
        st.deathAt = now;
        this.beat('تسقط، ثمّ تنهض. هكذا بقي الأربعة.');
      } else if (pct < 0.34 && now - st.lowAt > 24000) {
        st.lowAt = now;
        this.beat('لا تتراجع. الذهبُ لا يُشترى بالخوف.');
      }
    }, 600);
  },

  beat(text, ms) {
    if (typeof document === 'undefined') return;
    let host = document.querySelector('.beat');
    if (!host) { host = el('div', 'beat'); document.body.appendChild(host); }
    if (this._beatEl) { this._beatEl.classList.remove('on'); }
    const d = el('div', null, text);
    host.innerHTML = '';
    host.appendChild(d);
    requestAnimationFrame(() => d.classList.add('on'));
    clearTimeout(this._beatTimer);
    this._beatEl = d;
    this._beatTimer = setTimeout(() => d.classList.remove('on'), ms || 4200);
  }
};

// named beats the gameplay modules can fire: window.ArbaaStory.beat('firstKill')
const BEATS = {
  firstKill: 'أوّلُ دمٍ في الكهف. البابُ الآن مفتوح.',
  clear: 'صمتَ الكهف. لكنّه لا ينام طويلاً.',
  lowHp: 'لا تتراجع. الذهبُ لا يُشترى بالخوف.',
  death: 'تسقط، ثمّ تنهض. هكذا بقي الأربعة.',
  loot: 'شيءٌ لامع في العتمة.',
  level: 'خطوةٌ أخرى نحو الباب الأخير.',
  boss: 'شيءٌ كبيرٌ يتحرّك في العمق.'
};

if (typeof window !== 'undefined') {
  window.Cinema = Cinema;
  window.ArbaaStory = {
    beat(id, ms) { Cinema.beat(BEATS[id] || String(id), ms); },
    line(text, ms) { Cinema.beat(text, ms); }
  };
}
