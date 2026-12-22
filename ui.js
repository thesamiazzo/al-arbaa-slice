// DOM HUD: joystick, attack button, health bars, damage numbers, FPS readout.
export function createUI(root, opts = {}) {
  const el = (tag, cls, html) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    return e;
  };

  const hud = el('div', 'hud');
  root.appendChild(hud);

  // hero plate
  const plate = el('div', 'plate');
  plate.appendChild(el('div', 'pname', opts.heroName || 'البطل'));
  const hpWrap = el('div', 'bar hp');
  const hpFill = el('div', 'fill');
  hpWrap.appendChild(hpFill);
  plate.appendChild(hpWrap);
  hud.appendChild(plate);

  // fps
  const DEBUG_HUD = new URLSearchParams(location.search).has('debug');
  const fpsBox = el('div', 'fps', '— FPS');
  if (!DEBUG_HUD) fpsBox.style.display = 'none';
  hud.appendChild(fpsBox);

  // monster bar
  const mbar = el('div', 'mbar');
  mbar.appendChild(el('div', 'mname', opts.monsterName || 'العدو'));
  const mbarWrap = el('div', 'bar mhp');
  const mbarFill = el('div', 'fill');
  mbarWrap.appendChild(mbarFill);
  mbar.appendChild(mbarWrap);
  mbar.style.opacity = '0';
  hud.appendChild(mbar);

  // joystick
  const joy = el('div', 'joy');
  const knob = el('div', 'knob');
  joy.appendChild(knob);
  hud.appendChild(joy);

  // attack button
  const atk = el('button', 'atk', '<span>⚔</span><b>اهجم</b>');
  hud.appendChild(atk);

  // mute
  const mute = el('button', 'mute', '🔊');
  hud.appendChild(mute);

  // hint
  const hint = el('div', 'hint', opts.hint || 'حرّك بالعصا · اضغط اهجم');
  hud.appendChild(hint);
  setTimeout(() => hint.classList.add('fade'), 6500);

  // damage numbers layer
  const fxLayer = el('div', 'fx');
  hud.appendChild(fxLayer);

  const state = { x: 0, y: 0, mag: 0, attack: false };
  let joyId = null, cx = 0, cy = 0;
  const R = 46;

  const setKnob = (dx, dy) => {
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };

  const startJoy = (e) => {
    const t = e.changedTouches ? e.changedTouches[0] : e;
    joyId = e.changedTouches ? t.identifier : 'mouse';
    const r = joy.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
    moveJoy(e);
  };
  const moveJoy = (e) => {
    let t = null;
    if (e.changedTouches) {
      for (const c of e.changedTouches) if (c.identifier === joyId) t = c;
    } else if (joyId === 'mouse') t = e;
    if (!t) return;
    let dx = t.clientX - cx, dy = t.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
    setKnob(dx, dy);
    state.x = dx / R;
    state.y = -dy / R;
    state.mag = Math.min(1, d / R);
  };
  const endJoy = () => {
    joyId = null; state.x = 0; state.y = 0; state.mag = 0;
    setKnob(0, 0);
  };

  joy.addEventListener('touchstart', (e) => { e.preventDefault(); startJoy(e); }, { passive: false });
  joy.addEventListener('touchmove', (e) => { e.preventDefault(); moveJoy(e); }, { passive: false });
  joy.addEventListener('touchend', (e) => { e.preventDefault(); endJoy(); }, { passive: false });
  joy.addEventListener('touchcancel', (e) => { e.preventDefault(); endJoy(); }, { passive: false });
  joy.addEventListener('mousedown', (e) => { e.preventDefault(); startJoy(e); });
  window.addEventListener('mousemove', (e) => { if (joyId === 'mouse') moveJoy(e); });
  window.addEventListener('mouseup', () => { if (joyId === 'mouse') endJoy(); });

  atk.addEventListener('pointerdown', (e) => { e.preventDefault(); state.attack = true; atk.classList.add('down'); });
  atk.addEventListener('pointerup', () => atk.classList.remove('down'));
  atk.addEventListener('pointercancel', () => atk.classList.remove('down'));

  const keys = new Set();
  window.addEventListener('keydown', (e) => {
    keys.add(e.code);
    if (e.code === 'Space') { state.attack = true; e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));

  state.keys = keys;

  return {
    state,
    setHp(p) { hpFill.style.width = `${Math.max(0, p) * 100}%`; },
    setMonsterHp(p) {
      mbarFill.style.width = `${Math.max(0, p) * 100}%`;
      mbar.style.opacity = p > 0 && p < 1 ? '1' : p <= 0 ? '0' : '0.0';
    },
    showMonsterBar(v) { mbar.style.opacity = v ? '1' : '0'; },
    placeMonsterBar(x, y, visible) {
      mbar.style.transform = `translate(-50%,-100%) translate(${x}px, ${y}px)`;
      mbar.style.display = visible ? 'block' : 'none';
    },
    setFps(v) { if (!DEBUG_HUD) return; fpsBox.textContent = `${v} FPS`; fpsBox.classList.toggle('bad', v < 30); },
    onMute(fn) { mute.addEventListener('click', () => { fn(); mute.textContent = mute.textContent === '🔊' ? '🔇' : '🔊'; }); },
    damage(x, y, text, kind) {
      const d = el('div', 'dmg ' + (kind || ''), text);
      d.style.transform = `translate(${x}px, ${y}px)`;
      fxLayer.appendChild(d);
      setTimeout(() => d.remove(), 900);
    },
  };
}
