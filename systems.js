// Gameplay systems: loot, gear, inventory, shop, save/progression, a second
// room behind a door, and extra combat states (guard, dodge, hit-react variety).
// No character or environment art lives here: room two is the same room builder
// run twice with a doorway cut in the shared wall, gear reads through a data
// table of tints/scales plus a floor-decal aura, and the combat states are
// procedural poses layered over the six existing clips.
import * as THREE from 'three';

/* ---------------------------------------------------------------- data --- */
export const WEAPONS = [
  { id: 'w0', name: 'سيف الفارس', atk: 0, tint: 0xdfe0ee, scale: 1.0, price: 0 },
  { id: 'w1', name: 'سيف نحاسي', atk: 6, tint: 0xc98a3c, scale: 1.05, price: 120 },
  { id: 'w2', name: 'سيف فولاذي', atk: 14, tint: 0xd8e2ea, scale: 1.1, price: 320 },
  { id: 'w3', name: 'سيف ذهبي', atk: 24, tint: 0xf0c76a, scale: 1.16, price: 700 },
  { id: 'w4', name: 'سيف اللهب', atk: 36, tint: 0xff7a3c, scale: 1.22, price: 1400, glow: 0xff5522 },
];
export const ARMOURS = [
  { id: 'a0', name: 'دروع جلدية', def: 0, hp: 0, aura: 0x6b8f7a, price: 0 },
  { id: 'a1', name: 'دروع حديدية', def: 6, hp: 20, aura: 0x9aa7b5, price: 150 },
  { id: 'a2', name: 'دروع ذهبية', def: 14, hp: 45, aura: 0xf0c76a, price: 420 },
  { id: 'a3', name: 'دروع أسطورية', def: 24, hp: 80, aura: 0x8f6bff, price: 950 },
];
export const ITEMS = {
  potion_hp: { id: 'potion_hp', name: 'جرعة صحة', icon: '🧪', heal: 45, price: 40 },
  potion_atk: { id: 'potion_atk', name: 'جرعة قوة', icon: '⚗️', boost: 0.6, dur: 20, price: 65 },
};

const SAVE_KEY = 'arbaa.save.v1';

const weapon = (i) => WEAPONS[Math.max(0, Math.min(WEAPONS.length - 1, i | 0))];
const armour = (i) => ARMOURS[Math.max(0, Math.min(ARMOURS.length - 1, i | 0))];
const isWeapon = (id) => WEAPONS.some((w) => w.id === id);
const isArmour = (id) => ARMOURS.some((a) => a.id === id);
const itemDef = (id) => ITEMS[id] || null;
function gearName(id) {
  const w = WEAPONS.find((x) => x.id === id);
  if (w) return w.name;
  const a = ARMOURS.find((x) => x.id === id);
  if (a) return a.name;
  return itemDef(id) ? itemDef(id).name : id;
}
function tierOf(id) {
  let i = WEAPONS.findIndex((w) => w.id === id);
  if (i >= 0) return i;
  i = ARMOURS.findIndex((a) => a.id === id);
  return i >= 0 ? i : 0;
}

/* --------------------------------------------------------------- state --- */
function newState() {
  return { v: 1, gold: 0, xp: 0, level: 1, weapon: 0, armour: 0, bag: [], room: 0, cleared: [false, false], kills: 0, bestRoom: 0 };
}

function bagAdd(st, id, n = 1) {
  const slot = st.bag.find((e) => e.id === id);
  if (slot) slot.n = Math.min(99, slot.n + n);
  else st.bag.push({ id, n: Math.min(99, n) });
}
function bagCount(st, id) {
  const slot = st.bag.find((e) => e.id === id);
  return slot ? slot.n : 0;
}
function bagTake(st, id, n = 1) {
  const i = st.bag.findIndex((e) => e.id === id);
  if (i < 0) return false;
  st.bag[i].n -= n;
  if (st.bag[i].n <= 0) st.bag.splice(i, 1);
  return true;
}

function sanitize(raw) {
  const st = newState();
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return st;
  const num = (v, d, lo, hi) => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  st.gold = Math.floor(num(raw.gold, 0, 0, 999999));
  st.xp = Math.floor(num(raw.xp, 0, 0, 999999));
  st.level = Math.floor(num(raw.level, 1, 1, 40));
  st.weapon = Math.floor(num(raw.weapon, 0, 0, WEAPONS.length - 1));
  st.armour = Math.floor(num(raw.armour, 0, 0, ARMOURS.length - 1));
  st.room = Math.floor(num(raw.room, 0, 0, 1));
  st.kills = Math.floor(num(raw.kills, 0, 0, 99999));
  st.bestRoom = Math.floor(num(raw.bestRoom, 0, 0, 1));
  if (Array.isArray(raw.cleared)) st.cleared = [!!raw.cleared[0], !!raw.cleared[1]];
  if (Array.isArray(raw.bag)) {
    for (const e of raw.bag) {
      if (!e || typeof e.id !== 'string') continue;
      if (!itemDef(e.id) && !isWeapon(e.id) && !isArmour(e.id)) continue;
      bagAdd(st, e.id, Math.floor(num(e.n, 1, 1, 99)));
    }
  }
  return st;
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return newState();
    return sanitize(JSON.parse(raw));
  } catch (e) { return newState(); }
}
function writeSave(st) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(st)); } catch (e) {}
}

function statsOf(st) {
  const w = weapon(st.weapon), a = armour(st.armour);
  return {
    atk: 16 + w.atk + (st.level - 1) * 2,
    def: a.def + Math.floor((st.level - 1) * 0.5),
    hpMax: 100 + a.hp + (st.level - 1) * 10,
  };
}
const xpNeed = (level) => 40 + (level - 1) * 35;
function addXp(st, amount) {
  st.xp += amount;
  let gained = 0;
  while (st.xp >= xpNeed(st.level) && st.level < 40) {
    st.xp -= xpNeed(st.level);
    st.level++;
    gained++;
  }
  return gained;
}
function sellValue(id) {
  if (isWeapon(id) || isArmour(id)) {
    const t = tierOf(id);
    const base = isWeapon(id) ? WEAPONS[t].price : ARMOURS[t].price;
    return Math.max(20, Math.round(base * 0.45));
  }
  const d = itemDef(id);
  return d ? Math.max(8, Math.round(d.price * 0.45)) : 5;
}

/* ------------------------------------------------------------------ ui --- */
function injectStyle() {
  if (document.getElementById('sys-style')) return;
  const s = document.createElement('style');
  s.id = 'sys-style';
  s.textContent = `
.sys-stats{position:absolute;top:78px;right:12px;display:flex;gap:6px;flex-direction:column;align-items:flex-end;z-index:5}
.sys-stat{display:flex;align-items:center;gap:5px;padding:4px 9px;border-radius:10px;font-size:12px;
  background:rgba(6,18,14,.5);border:1px solid rgba(217,180,90,.3);color:#f6e2b0;pointer-events:auto}
.sys-stat b{font-size:13px;color:#ffe9a8;font-weight:800}
.sys-stat small{color:#9fc2ae;font-size:10px}
.sys-acts{position:absolute;right:22px;bottom:132px;display:flex;flex-direction:column;gap:10px;pointer-events:auto;z-index:5}
.sys-btn{width:54px;height:54px;border-radius:50%;font-size:21px;line-height:1;cursor:pointer;
  display:flex;align-items:center;justify-content:center;color:#f2e6c4;
  background:radial-gradient(circle at 36% 30%,rgba(40,74,62,.95),rgba(8,20,16,.95));
  border:1px solid rgba(217,180,90,.5);box-shadow:0 4px 14px rgba(0,0,0,.45)}
.sys-btn .lbl{font-size:12px;font-weight:700;color:#f2e6c4;letter-spacing:.2px}
.sys-btn:active,.sys-btn.down{transform:scale(.93);border-color:#ffe08a}
.sys-panel{position:absolute;inset:0;z-index:8;display:none;align-items:flex-end;justify-content:center;
  background:rgba(3,9,7,.62);backdrop-filter:blur(3px);pointer-events:auto}
.sys-panel.on{display:flex}
.sys-card{width:100%;max-width:430px;max-height:78vh;overflow:auto;border-radius:18px 18px 0 0;
  background:linear-gradient(180deg,rgba(14,34,27,.98),rgba(6,16,12,.99));
  border:1px solid rgba(217,180,90,.35);border-bottom:none;padding:14px 14px 18px;
  box-shadow:0 -10px 40px rgba(0,0,0,.6)}
.sys-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.sys-head h3{margin:0;font-size:15px;color:#f6e2b0;letter-spacing:.4px}
.sys-x{width:30px;height:30px;border-radius:50%;background:rgba(255,255,255,.07);
  border:1px solid rgba(217,180,90,.35);color:#f6e2b0;font-size:15px;cursor:pointer}
.sys-tabs{display:flex;gap:6px;margin-bottom:10px;flex-wrap:wrap}
.sys-tab{padding:6px 12px;border-radius:20px;font-size:12px;cursor:pointer;color:#bfd8c9;
  background:rgba(255,255,255,.05);border:1px solid rgba(217,180,90,.22)}
.sys-tab.on{background:rgba(217,180,90,.2);color:#ffe9a8;border-color:rgba(217,180,90,.6)}
.sys-row{display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:12px;margin-bottom:7px;
  background:rgba(255,255,255,.04);border:1px solid rgba(217,180,90,.16)}
.sys-row .ico{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;
  font-size:18px;background:rgba(0,0,0,.35);border:1px solid rgba(217,180,90,.25);flex:0 0 auto}
.sys-row .txt{flex:1;min-width:0}
.sys-row .nm{font-size:13px;color:#eef6ee}
.sys-row .sub{font-size:11px;color:#96b7a6;margin-top:2px}
.sys-row .sub .up{color:#8fe0a8}
.sys-row .sub .no{color:#ff9d88}
.sys-act{padding:6px 11px;border-radius:9px;font-size:12px;cursor:pointer;white-space:nowrap;
  background:linear-gradient(180deg,#ffe9a8,#c08a2a);color:#2a1a06;font-weight:800;border:none}
.sys-act.ghost{background:rgba(255,255,255,.07);color:#cfe3d6;border:1px solid rgba(217,180,90,.3);font-weight:600}
.sys-act:disabled{opacity:.4}
.sys-empty{padding:22px 8px;text-align:center;color:#8fae9e;font-size:12px;line-height:1.7}
.sys-sub{font-size:11px;color:#9fc2ae;margin:10px 2px 6px}
.sys-gold{font-size:12px;color:#ffe9a8;margin-bottom:6px}
.sys-toast{position:absolute;left:50%;bottom:200px;transform:translateX(-50%);z-index:9;
  display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none}
.sys-toast div{padding:7px 14px;border-radius:20px;font-size:12px;color:#fff6dc;
  background:rgba(8,22,17,.9);border:1px solid rgba(217,180,90,.45);animation:sysPop .3s ease-out}
@keyframes sysPop{from{opacity:0;transform:translateY(8px) scale(.94)}to{opacity:1;transform:none}}
`;
  document.head.appendChild(s);
}

const el = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};

function buildUI(host, h) {
  injectStyle();

  const stats = el('div', 'sys-stats');
  const goldEl = el('div', 'sys-stat', '🪙 <b>0</b>');
  const lvlEl = el('div', 'sys-stat', '⭐ <b>1</b><small>المستوى</small>');
  stats.appendChild(goldEl); stats.appendChild(lvlEl);
  host.appendChild(stats);

  const acts = el('div', 'sys-acts');
  const bBlock = el('button', 'sys-btn', '<span class="lbl">صد</span>');
  const bDodge = el('button', 'sys-btn', '<span class="lbl">تفادي</span>');
  const bBag = el('button', 'sys-btn', '<span class="lbl">حقيبة</span>');
  bBlock.title = 'صد'; bDodge.title = 'تفادي'; bBag.title = 'الحقيبة';
  acts.appendChild(bBlock); acts.appendChild(bDodge); acts.appendChild(bBag);
  host.appendChild(acts);

  const toastBox = el('div', 'sys-toast');
  host.appendChild(toastBox);

  const inv = el('div', 'sys-panel');
  const invCard = el('div', 'sys-card');
  const invHead = el('div', 'sys-head', '<h3>الحقيبة</h3>');
  const invX = el('button', 'sys-x', '✕');
  invHead.appendChild(invX);
  invCard.appendChild(invHead);
  const invBody = el('div', '');
  invCard.appendChild(invBody);
  inv.appendChild(invCard);
  host.appendChild(inv);

  const shop = el('div', 'sys-panel');
  const shopCard = el('div', 'sys-card');
  const shopHead = el('div', 'sys-head', '<h3>المقام · شراء وترقية</h3>');
  const shopX = el('button', 'sys-x', '✕');
  shopHead.appendChild(shopX);
  shopCard.appendChild(shopHead);
  const shopGold = el('div', 'sys-gold', '');
  shopCard.appendChild(shopGold);
  const shopTabs = el('div', 'sys-tabs');
  shopCard.appendChild(shopTabs);
  const shopBody = el('div', '');
  shopCard.appendChild(shopBody);
  shop.appendChild(shopCard);
  host.appendChild(shop);

  let openPanel = null;

  function toast(msg) {
    const d = el('div', '', msg);
    toastBox.appendChild(d);
    setTimeout(() => d.remove(), 2400);
    while (toastBox.children.length > 3) toastBox.firstChild.remove();
  }

  function row(icon, name, sub, buttons) {
    const r = el('div', 'sys-row');
    r.appendChild(el('div', 'ico', icon));
    const t = el('div', 'txt');
    t.appendChild(el('div', 'nm', name));
    if (sub) t.appendChild(el('div', 'sub', sub));
    r.appendChild(t);
    for (const b of buttons || []) r.appendChild(b);
    return r;
  }

  function actBtn(label, fn, ghost, disabled) {
    const b = el('button', 'sys-act' + (ghost ? ' ghost' : ''), label);
    if (disabled) b.disabled = true;
    b.addEventListener('click', (ev) => { ev.stopPropagation(); fn(); });
    return b;
  }

  function renderInv() {
    const st = h.state();
    invBody.innerHTML = '';
    const gear = st.bag.filter((e) => isWeapon(e.id) || isArmour(e.id));
    const items = st.bag.filter((e) => !isWeapon(e.id) && !isArmour(e.id));
    const w = weapon(st.weapon), a = armour(st.armour);
    invBody.appendChild(el('div', 'sys-sub', 'المجهّز'));
    invBody.appendChild(row('⚔️', w.name, `هجوم +${w.atk}`, [actBtn('مجهّز', () => {}, true, true)]));
    invBody.appendChild(row('🛡', a.name, `دفاع +${a.def} · صحة +${a.hp}`, [actBtn('مجهّز', () => {}, true, true)]));
    if (gear.length) {
      invBody.appendChild(el('div', 'sys-sub', 'عتاد في الحقيبة'));
      for (const e of gear) {
        const isW = isWeapon(e.id);
        const tier = tierOf(e.id);
        const cur = isW ? st.weapon : st.armour;
        const better = tier > cur;
        const tag = better ? '<span class="up">أفضل من المجهّز</span>' : '<span class="no">أضعف من المجهّز</span>';
        const sub = isW ? `هجوم +${WEAPONS[tier].atk} · ${tag}` : `دفاع +${ARMOURS[tier].def} · ${tag}`;
        invBody.appendChild(row(isW ? '⚔️' : '🛡', gearName(e.id) + (e.n > 1 ? ` ×${e.n}` : ''), sub, [
          actBtn('تجهيز', () => h.onEquip(e.id)),
          actBtn('بيع', () => h.onSell(e.id, 1), true),
        ]));
      }
    }
    if (items.length) {
      invBody.appendChild(el('div', 'sys-sub', 'أدوات'));
      for (const e of items) {
        const d = itemDef(e.id);
        const sub = d.heal ? `يشفي ${d.heal} صحة` : `قوة +${Math.round(d.boost * 100)}% لمدة ${d.dur} ثانية`;
        invBody.appendChild(row(d.icon, d.name + (e.n > 1 ? ` ×${e.n}` : ''), sub, [
          actBtn('استخدام', () => h.onUse(e.id)),
          actBtn('بيع', () => h.onSell(e.id, 1), true),
        ]));
      }
    }
    if (!gear.length && !items.length) {
      invBody.appendChild(el('div', 'sys-empty', 'الحقيبة فاضية.<br>اقتل الأعداء، ثم اجمع اللي يسقط على الأرض.'));
    }
  }

  let shopTab = 'weapon';
  function renderShop() {
    const st = h.state();
    shopGold.textContent = `رصيدك: ${st.gold} 🪙`;
    shopTabs.innerHTML = '';
    for (const [id, label] of [['weapon', 'أسلحة'], ['armour', 'دروع'], ['items', 'أدوات']]) {
      const t = el('div', 'sys-tab' + (shopTab === id ? ' on' : ''), label);
      t.addEventListener('click', () => { shopTab = id; renderShop(); });
      shopTabs.appendChild(t);
    }
    shopBody.innerHTML = '';
    if (shopTab === 'weapon' || shopTab === 'armour') {
      const isW = shopTab === 'weapon';
      const list = isW ? WEAPONS : ARMOURS;
      const cur = isW ? st.weapon : st.armour;
      for (let i = 1; i < list.length; i++) {
        const it = list[i];
        const owned = i <= cur;
        const next = i === cur + 1;
        const sub = isW ? `هجوم +${it.atk}` : `دفاع +${it.def} · صحة +${it.hp}`;
        let btns;
        if (owned) btns = [actBtn('تملكه', () => {}, true, true)];
        else if (!next) btns = [actBtn(`${it.price} 🪙`, () => {}, true, true)];
        else btns = [actBtn(`${it.price} 🪙`, () => h.onBuy(isW ? 'weapon' : 'armour', i), false, st.gold < it.price)];
        shopBody.appendChild(row(isW ? '⚔️' : '🛡', it.name, sub, btns));
      }
      shopBody.appendChild(el('div', 'sys-sub', 'الترقية تشتري المستوى التالي مباشرة.'));
    } else {
      for (const key in ITEMS) {
        const d = ITEMS[key];
        const sub = d.heal ? `يشفي ${d.heal} صحة` : `قوة +${Math.round(d.boost * 100)}% لمدة ${d.dur} ثانية`;
        shopBody.appendChild(row(d.icon, d.name, `${sub} · تملك ${bagCount(st, d.id)}`, [
          actBtn(`${d.price} 🪙`, () => h.onBuyItem(d.id), false, st.gold < d.price),
        ]));
      }
    }
  }

  function show(which) {
    openPanel = which;
    inv.classList.toggle('on', which === 'inv');
    shop.classList.toggle('on', which === 'shop');
    if (which === 'inv') renderInv();
    if (which === 'shop') renderShop();
    h.onPanel(!!which);
  }

  invX.addEventListener('click', () => show(null));
  shopX.addEventListener('click', () => show(null));
  inv.addEventListener('click', (e) => { if (e.target === inv) show(null); });
  shop.addEventListener('click', (e) => { if (e.target === shop) show(null); });
  bBag.addEventListener('click', () => show(openPanel === 'inv' ? null : 'inv'));

  return {
    toast,
    show,
    close: () => show(null),
    isOpen: () => !!openPanel,
    open: () => openPanel,
    refresh: () => { if (openPanel === 'inv') renderInv(); if (openPanel === 'shop') renderShop(); },
    setGold(g) { goldEl.innerHTML = `🪙 <b>${g}</b>`; },
    setLevel(l) { lvlEl.innerHTML = `⭐ <b>${l}</b><small>المستوى</small>`; },
    blockButton: bBlock,
    dodgeButton: bDodge,
  };
}

/* --------------------------------------------------------------- world --- */
export const ROOM2_Z = 14;
const GAP = 1.4;        // half width of the doorway
const ROOM_HALF = 7;    // walls sit at +-7
const DOOR2_LIM = ROOM2_Z + ROOM_HALF - 0.65; // far wall of room two, inside face
const HERO_CLEAR = 1.7;   // no enemy spawns closer than this to the hero
const ENEMY_CLEAR = 1.5;  // ...or this close to another enemy
const KEEP_CLEAR = 1.15;  // soft separation held during play
const BODY_CLEAR = 0.95;  // an enemy never stands inside the hero

// Hides one wall of the shipped room and puts two segments back with a doorway
// gap between them. Same mesh, same material, no new art.
function cutDoorway(group, localZ) {
  if (!group) return null;
  const wall = group.children.find((o) => o.isMesh && Math.abs(o.position.z - localZ) < 0.01 && o.scale.x > 10);
  if (!wall) return null;
  wall.visible = false;
  const H = wall.scale.y, T = wall.scale.z;
  const w = ROOM_HALF - GAP;
  for (const sign of [-1, 1]) {
    const m = new THREE.Mesh(wall.geometry, wall.material);
    m.position.set(sign * (ROOM_HALF - w / 2), H / 2, localZ);
    m.scale.set(w, H, T);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
  return { material: wall.material, geometry: wall.geometry, height: H, thickness: T };
}

function buildWorld(ctx) {
  const { scene, renderer, buildDungeon } = ctx;
  const before = new Set(scene.children);
  const handle = buildDungeon(scene, renderer);
  const added = scene.children.filter((o) => !before.has(o));
  const group = added.find((o) => o.isGroup) || null;
  const wallA = cutDoorway(group, ROOM_HALF);
  return { roomA: { handle, group, added }, wallA, walls: collectWalls(group) };
}

// Room two is only built when the player first walks toward the door: on a phone
// on mobile data the second room's canvas textures and geometry were 3.7 s of
// load for a room you cannot see yet.
function buildRoomTwo(ctx) {
  const { scene, renderer, buildDungeon } = ctx;
  const before = new Set(scene.children);
  const handle = buildDungeon(scene, renderer);
  const added = scene.children.filter((o) => !before.has(o));
  const group = added.find((o) => o.isGroup) || null;
  for (const o of added) if (o !== group) scene.remove(o);
  if (group) group.position.z = ROOM2_Z;
  const wallB = cutDoorway(group, -ROOM_HALF);
  return { handle, group, wallB, walls: collectWalls(group) };
}

// A dark shell behind the walls: when a wall fades for the camera it opens onto
// shadow, not onto the void.
function addDarkShell(scene, group, zc) {
  const shell = new THREE.Mesh(
    new THREE.BoxGeometry(15.4, 9, 15.4),
    new THREE.MeshBasicMaterial({ color: 0x05080c, side: THREE.BackSide, fog: true }),
  );
  shell.position.set(0, 3.6, zc);
  shell.renderOrder = -1;
  scene.add(shell);
  return shell;
}

// The shipped room draws its brazier fire as a sphere, which reads as a solid
// egg at phone size. The integrated build's cone flame is what we want, so the
// flame geometry is swapped here instead of in dungeon.js (art team's file).
function fixFlames(group) {
  if (!group) return;
  let swapped = 0;
  group.traverse((o) => {
    if (!o.isMesh || !o.geometry || o.geometry.type !== 'SphereGeometry') return;
    const m = o.material;
    if (!m || !m.isMeshBasicMaterial || !m.transparent) return;
    const p = o.geometry.parameters || {};
    if (Math.abs((p.radius || 0) - 0.22) > 0.01) return;
    o.geometry = new THREE.ConeGeometry(0.2, 0.62, 8);
    o.scale.y = 1.5;
    swapped++;
  });
  return swapped;
}

// Walls that sit between the camera and the hero fade out, the way an isometric
// game has to do it when the camera pulls back past a wall.
function collectWalls(group) {
  const out = [];
  if (!group) return out;
  for (const o of group.children) {
    if (!o.isMesh || !o.scale || Math.abs(o.scale.y - 4.2) > 0.01) continue;
    const alongX = o.scale.x > 0.6;      // a wall running along x, facing +-z
    const localZ = o.position.z;
    const nx = alongX ? 0 : (o.position.x > 0 ? 1 : -1);
    const nz = alongX ? (localZ > 0 ? 1 : -1) : 0;
    if (o.material) {
      o.material = o.material.clone();
      o.material.transparent = true;
    }
    out.push({ mesh: o, mat: o.material, nx, nz, x: o.position.x + group.position.x, z: o.position.z + group.position.z, op: 1 });
  }
  return out;
}

function buildDoor(scene, wallA) {
  const g = new THREE.Group();
  const frameMat = wallA ? wallA.material : new THREE.MeshStandardMaterial({ color: 0x6a7480, roughness: 0.9 });
  for (const x of [-1.55, 1.55]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.42, 3.9, 0.6), frameMat);
    p.position.set(x, 1.95, 0);
    p.castShadow = true;
    g.add(p);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.5, 0.6), frameMat);
  lintel.position.set(0, 3.9, 0);
  lintel.castShadow = true;
  g.add(lintel);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(2.7, 3.5, 0.34),
    new THREE.MeshStandardMaterial({ color: 0x363f4a, roughness: 0.85, metalness: 0.25 }));
  slab.position.set(0, 1.75, 0);
  slab.castShadow = true;
  g.add(slab);
  const glowTex = makeGlowTexture();
  const rune = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55, color: 0xffb45a,
  }));
  rune.position.set(0, 2.1, 0.26);
  rune.scale.setScalar(1.6);
  g.add(rune);
  g.position.z = ROOM_HALF;
  scene.add(g);
  return { group: g, slab, rune, open: 0 };
}

let GLOW_CACHE = null;
function makeGlowTexture() {
  if (GLOW_CACHE) return GLOW_CACHE;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,220,160,1)');
  grd.addColorStop(0.35, 'rgba(255,170,80,0.55)');
  grd.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  GLOW_CACHE = t;
  return t;
}

function makeRingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(0.52, 'rgba(255,255,255,0)');
  grd.addColorStop(0.70, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.86, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Shop shrine: pedestal and a floating coin, built from the room's primitives.
function buildShrine(scene, x, z) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.6, metalness: 0.5 });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.62, 0.28, 10), mat);
  base.position.y = 0.14;
  base.castShadow = true;
  g.add(base);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.34, 1.05, 10), mat);
  col.position.y = 0.78;
  col.castShadow = true;
  g.add(col);
  const gold = new THREE.MeshStandardMaterial({ color: 0xdfe0ee, roughness: 0.25, metalness: 1, emissive: 0x6e4a12, emissiveIntensity: 0.55 });
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 14), gold);
  coin.rotation.x = Math.PI / 2;
  coin.position.y = 1.55;
  g.add(coin);
  const light = new THREE.PointLight(0xffcf8a, 9, 8, 2);
  light.position.y = 1.7;
  g.add(light);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8, color: 0xffcf8a,
  }));
  halo.position.y = 1.55;
  halo.scale.setScalar(1.9);
  g.add(halo);
  g.position.set(x, 0, z);
  scene.add(g);
  return { group: g, coin, halo, x, z };
}

function dropMesh(kind, tint) {
  const g = new THREE.Group();
  if (kind === 'gold') {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 12),
      new THREE.MeshStandardMaterial({ color: 0xffd24a, roughness: 0.28, metalness: 1, emissive: 0x5e4a20, emissiveIntensity: 0.6 }));
    m.rotation.x = Math.PI / 2;
    g.add(m);
  } else if (kind === 'gear') {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3),
      new THREE.MeshStandardMaterial({ color: tint || 0xd8e2ea, roughness: 0.3, metalness: 0.9, emissive: 0x101010, emissiveIntensity: 0.5 }));
    m.rotation.set(0.5, 0.7, 0.2);
    g.add(m);
  } else {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshStandardMaterial({ color: tint || 0xe45c4c, roughness: 0.15, metalness: 0.2, emissive: tint || 0xe45c4c, emissiveIntensity: 0.8 }));
    g.add(m);
  }
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    opacity: 0.85, color: kind === 'gold' ? 0xffd24a : (tint || 0xe45c4c),
  }));
  halo.scale.setScalar(0.85);
  g.add(halo);
  return g;
}

/* ------------------------------------------------- combat states + gear --- */
function makeAura(parent) {
  const mat = new THREE.MeshBasicMaterial({
    map: makeRingTexture(), transparent: true, depthWrite: false,
    blending: THREE.AdditiveBlending, opacity: 0.6, color: 0x6b8f7a,
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 2.9), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

// Weapon tiers are a tint and a scale on the existing sword mesh, driven by the
// WEAPONS table so real meshes can replace them later as a data change.
function applyWeaponTint(model, tier) {
  const w = weapon(tier);
  const sword = model && model.getObjectByName('sword');
  if (!sword) return;
  sword.scale.setScalar(w.scale || 1);
  sword.traverse((o) => {
    if (!o.isMesh || !o.material || !o.material.color) return;
    const p = o.geometry && o.geometry.parameters;
    const tall = p && p.height !== undefined ? p.height >= 0.14 : true;
    if (!tall) return;
    o.material.color.setHex(w.tint);
    if (o.material.emissive) {
      o.material.emissive.setHex(w.glow || 0);
      o.material.emissiveIntensity = w.glow ? 0.8 : 0;
    }
  });
}

function collectBones(model) {
  const b = {};
  if (!model) return b;
  model.traverse((o) => { if (o.isBone) b[o.name] = o; });
  return b;
}

const GUARD_OFFSETS = {
  upper: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.05),
  lower: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.25),
  right: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.45),
};

// Guard pose: sword arm brought across the chest. The offset is multiplied on
// top of whatever the clip produced this frame, so the idle keeps breathing.
function applyGuard(bones, w) {
  if (!bones.upperarm_l || !bones.lowerarm_l || w <= 0.001) return;
  const tmp = new THREE.Quaternion();
  const id = new THREE.Quaternion();
  tmp.copy(GUARD_OFFSETS.upper).slerp(id, 1 - w);
  bones.upperarm_l.quaternion.multiply(tmp);
  tmp.copy(GUARD_OFFSETS.lower).slerp(id, 1 - w);
  bones.lowerarm_l.quaternion.multiply(tmp);
  if (bones.upperarm_r) {
    tmp.copy(GUARD_OFFSETS.right).slerp(id, 1 - w);
    bones.upperarm_r.quaternion.multiply(tmp);
  }
}

// Hit-react variety over the single hit clip: speed, recoil and head snap.
export const REACT_STYLES = [
  { name: 'flinch', speed: 2.0, stun: 0.2, push: 0.15, head: 0.35 },
  { name: 'stagger', speed: 1.2, stun: 0.55, push: 0.85, head: 0.15 },
  { name: 'heavy', speed: 1.0, stun: 0.75, push: 1.3, head: 0.5 },
];

// Inside-face bounds of a room, used by spawning and by the push-apart so
// nothing is ever shoved through a wall or through the door slab.
function roomBounds(room, cleared) {
  if (room === 0) return { x0: -6.2, x1: 6.2, z0: -6.2, z1: cleared ? 6.2 : 6.2 };
  return { x0: -6.2, x1: 6.2, z0: 8.0, z1: 20.2 };
}

function clampToRoom(pos, room, cleared) {
  const b = roomBounds(room, cleared);
  pos.x = Math.max(b.x0, Math.min(b.x1, pos.x));
  pos.z = Math.max(b.z0, Math.min(b.z1, pos.z));
  return pos;
}

/* ------------------------------------------------------------- systems --- */
export function installSystems(ctx) {
  const { scene, camera, hero, enemies, ui, sound, spawnEnemy, buildDungeon, fadeTo, burst, camYaw } = ctx;
  const st = loadSave();
  const stats = statsOf(st);

  let saveTimer = 0;
  function save() { saveTimer = 0; writeSave(st); }

  hero.maxHp = stats.hpMax;
  hero.hp = stats.hpMax;
  hero.guard = 0; hero.guardBlend = 0; hero.dodgeT = 0;
  hero.dodgeDir = new THREE.Vector3();
  hero.boostT = 0; hero.boostMul = 0; hero.react = 0;
  hero.reactDir = new THREE.Vector3();
  hero.bones = collectBones(hero.model);

  /* world */
  const world = buildWorld({ scene, renderer: ctx.renderer, buildDungeon });
  fixFlames(world.roomA.group);
  let roomB = null;
  const ctxWorld = { scene, renderer: ctx.renderer, buildDungeon };
  const door = buildDoor(scene, world.wallA);
  const shrine = buildShrine(scene, 4.6, 2.0);
  let room = Math.max(0, Math.min(1, st.room));

  const rooms = [world.roomA, null];
  function setRoom(next) {
    room = next;
    if (world.roomA.group) world.roomA.group.visible = room === 0;
    if (roomB && roomB.group) roomB.group.visible = room === 1;
    st.room = room;
    st.bestRoom = Math.max(st.bestRoom, room);
    save();
  }
  setRoom(room);

  /* enemies */
  const cfgRoom0 = { hp: 60, dmgMin: 7, dmgMax: 11, speed: 2.2 };
  const cfgRoom1 = { hp: 95, dmgMin: 10, dmgMax: 16, speed: 2.6 };
  const spawns = [
    [0, [[-4.2, -3.4], [4.2, -3.8], [-4.4, 3.2], [4.4, 3.6]], cfgRoom0],
    [1, [[-4.2, 10.0], [4.2, 11.0], [-4.6, 15.0], [4.6, 16.0], [0, 19.2], [0, 9.2]], cfgRoom1],
  ];
  // A spawn point is moved off the hero and off any enemy already standing
  // there: rings of candidates outward from the wanted spot, first free one wins.
  function freeSpot(x, z, r) {
    const b = roomBounds(r, st.cleared[0]);
    const heroPos = hero.root.position;
    const ok = (px, pz) => {
      if (px < b.x0 || px > b.x1 || pz < b.z0 || pz > b.z1) return false;
      if (Math.hypot(px - heroPos.x, pz - heroPos.z) < HERO_CLEAR) return false;
      for (const o of enemies) {
        if (o.room !== r || o.dead > 0) continue;
        if (Math.hypot(px - o.root.position.x, pz - o.root.position.z) < ENEMY_CLEAR) return false;
      }
      return true;
    };
    if (ok(x, z)) return { x, z };
    for (let ring = 1; ring <= 4; ring++) {
      const rad = ring * 1.4;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + ring * 0.4;
        const px = x + Math.cos(a) * rad;
        const pz = z + Math.sin(a) * rad;
        if (ok(px, pz)) return { x: px, z: pz };
      }
    }
    const p = clampToRoom(new THREE.Vector3(x, 0, z), r, st.cleared[0]);
    return { x: p.x, z: p.z };
  }

  function spawnRoom(r) {
    const entry = spawns.find((x) => x[0] === r);
    for (const [x, z] of entry[1]) {
      const spot = freeSpot(x, z, r);
      const e = spawnEnemy(spot.x, spot.z, r, entry[2]);
      if (e) {
        e.room = r;
        e.cfg = entry[2];
        e.bones = collectBones(e.model);
        e.react = null;
        e.home.set(spot.x, 0, spot.z);
      }
    }
  }
  spawnRoom(0);

  function ensureRoomB() {
    if (roomB) return roomB;
    roomB = buildRoomTwo(ctxWorld);
    fixFlames(roomB.group);
    for (const w of roomB.walls) world.walls.push(w);
    if (roomB.group) roomB.group.visible = room === 1;
    spawnRoom(1);
    return roomB;
  }
  rooms[1] = { get group() { return roomB ? roomB.group : null; }, get handle() { return roomB ? roomB.handle : null; } };
  for (const e of enemies) if (e.room === undefined) e.room = 0;
  if (room === 1) ensureRoomB();

  /* gear readability */
  const aura = makeAura(hero.root);
  function refreshGear() {
    aura.material.color.setHex(armour(st.armour).aura);
    applyWeaponTint(hero.model, st.weapon);
  }
  refreshGear();

  /* drops */
  const drops = [];
  function spawnDrop(kind, pos, payload) {
    const mesh = dropMesh(kind, payload.tint);
    mesh.position.set(pos.x + (Math.random() - 0.5) * 0.8, 0.55, pos.z + (Math.random() - 0.5) * 0.8);
    scene.add(mesh);
    drops.push({ mesh, kind, payload, t: 0, base: mesh.position.y });
  }
  function pickup(d) {
    const p = d.payload;
    if (d.kind === 'gold') {
      st.gold += p.amount;
      uiSys.setGold(st.gold);
      if (sound.pluck) sound.pluck(880, 0.06);
      uiSys.toast(`+${p.amount} ذهب`);
    } else if (d.kind === 'potion') {
      bagAdd(st, p.id, 1);
      uiSys.toast(`حصلت على ${itemDef(p.id).name}`);
      if (sound.pluck) sound.pluck(1180, 0.06);
    } else {
      const better = p.tier > (isWeapon(p.id) ? st.weapon : st.armour);
      bagAdd(st, p.id, 1);
      uiSys.toast(`${better ? '⭐ ' : ''}${gearName(p.id)}`);
      if (sound.pluck) sound.pluck(660, 0.07);
    }
    save();
    uiSys.refresh();
  }

  /* ui */
  const uiSys = buildUI(document.getElementById('app'), {
    state: () => st,
    onPanel: (open) => { api._paused = open; },
    onUse: (id) => {
      const d = itemDef(id);
      if (!d) return;
      if (d.heal) {
        if (hero.hp >= hero.maxHp - 0.5) { uiSys.toast('صحتك كاملة'); return; }
        hero.hp = Math.min(hero.maxHp, hero.hp + d.heal);
        ui.damage(window.innerWidth / 2, window.innerHeight * 0.5, `+${d.heal}`, '');
      } else if (d.boost) {
        hero.boostT = d.dur;
        hero.boostMul = d.boost;
        uiSys.toast(`قوة +${Math.round(d.boost * 100)}% لمدة ${d.dur} ثانية`);
      }
      bagTake(st, id, 1);
      save(); uiSys.refresh();
    },
    onEquip: (id) => {
      if (isWeapon(id)) {
        st.weapon = tierOf(id);
        applyWeaponTint(hero.model, st.weapon);
        uiSys.toast(`جهّزت ${weapon(st.weapon).name}`);
      } else if (isArmour(id)) {
        const before = hero.maxHp;
        st.armour = tierOf(id);
        hero.maxHp = statsOf(st).hpMax;
        hero.hp = Math.min(hero.maxHp, hero.hp + (hero.maxHp - before));
        aura.material.color.setHex(armour(st.armour).aura);
        uiSys.toast(`جهّزت ${armour(st.armour).name}`);
      }
      bagTake(st, id, 1);
      save(); uiSys.refresh();
    },
    onSell: (id, n) => {
      const v = sellValue(id) * (n || 1);
      bagTake(st, id, n || 1);
      st.gold += v;
      uiSys.setGold(st.gold);
      uiSys.toast(`بعت بـ ${v} ذهب`);
      save(); uiSys.refresh();
    },
    onBuy: (kind, tier) => {
      const list = kind === 'weapon' ? WEAPONS : ARMOURS;
      const it = list[tier];
      if (!it || st.gold < it.price) return;
      st.gold -= it.price;
      if (kind === 'weapon') st.weapon = tier;
      else {
        const before = hero.maxHp;
        st.armour = tier;
        hero.maxHp = statsOf(st).hpMax;
        hero.hp = Math.min(hero.maxHp, hero.hp + (hero.maxHp - before));
      }
      refreshGear();
      uiSys.setGold(st.gold);
      uiSys.toast(`اشتريت ${it.name}`);
      if (sound.pluck) sound.pluck(990, 0.07);
      save(); uiSys.refresh();
    },
    onBuyItem: (id) => {
      const d = itemDef(id);
      if (!d || st.gold < d.price) return;
      st.gold -= d.price;
      bagAdd(st, id, 1);
      uiSys.setGold(st.gold);
      uiSys.toast(`اشتريت ${d.name}`);
      save(); uiSys.refresh();
    },
  });
  uiSys.setGold(st.gold);
  uiSys.setLevel(st.level);

  /* guard + dodge */
  function setGuard(on) {
    if (hero.dodgeT > 0) on = false;
    hero.guard = on ? 1 : 0;
    uiSys.blockButton.classList.toggle('down', !!on);
  }
  function dodge() {
    if (hero.dodgeT > 0 || hero.guard > 0) return;
    const dir = new THREE.Vector3();
    const s = ui.state;
    if (Math.hypot(s.x, s.y) > 0.12) {
      const fwd = new THREE.Vector3(-Math.sin(camYaw()), 0, -Math.cos(camYaw()));
      const right = new THREE.Vector3(Math.cos(camYaw()), 0, -Math.sin(camYaw()));
      dir.addScaledVector(fwd, s.y).addScaledVector(right, s.x);
    }
    if (dir.lengthSq() < 0.01) dir.set(Math.sin(hero.yaw), 0, Math.cos(hero.yaw));
    dir.normalize();
    hero.dodgeDir.copy(dir);
    hero.dodgeT = 0.34;
    hero.dodgeYaw = Math.atan2(dir.x, dir.z);
    hero.invuln = Math.max(hero.invuln, 0.42);
    burst(hero.root.position.clone().add(new THREE.Vector3(0, 0.25, 0)), 14, 0x707070, 1.6);
    if (sound.footstep) sound.footstep(true);
    uiSys.toast('تفادي');
  }
  uiSys.blockButton.addEventListener('pointerdown', (e) => { e.preventDefault(); setGuard(true); });
  uiSys.blockButton.addEventListener('pointerup', () => setGuard(false));
  uiSys.blockButton.addEventListener('pointercancel', () => setGuard(false));
  uiSys.blockButton.addEventListener('pointerleave', () => setGuard(false));
  uiSys.dodgeButton.addEventListener('pointerdown', (e) => { e.preventDefault(); dodge(); });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setGuard(true);
    if (e.code === 'KeyF') dodge();
    if (e.code === 'KeyI') uiSys.show(uiSys.open() === 'inv' ? null : 'inv');
    if (e.code === 'KeyB' || e.code === 'KeyE') tryShop();
    if (e.code === 'Escape' && uiSys.isOpen()) uiSys.close();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') setGuard(false);
  });

  function nearShrine() {
    const p = hero.root.position;
    return room === 0 && Math.hypot(p.x - shrine.x, p.z - shrine.z) < 2.7;
  }
  function tryShop() {
    if (!nearShrine()) { uiSys.toast('اقترب من المقام الذهبي في الغرفة الأولى'); return; }
    uiSys.show(uiSys.open() === 'shop' ? null : 'shop');
  }
  let shrineLatch = false;

  function checkClear(r) {
    if (st.cleared[r]) return;
    if (enemies.some((e) => e.room === r && e.dead <= 0 && e.hp > 0)) return;
    st.cleared[r] = true;
    const bonus = r === 0 ? 80 : 200;
    st.gold += bonus;
    uiSys.setGold(st.gold);
    uiSys.toast(r === 0 ? `الغرفة الأولى نُظّفت · +${bonus} ذهب · الباب فتح` : `الغرفة الثانية نُظّفت · +${bonus} ذهب`);
    burst(hero.root.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 34, 0xffd24a, 3.4);
    save();
  }

  const api = {
    get room() { return room; },
    get paused() { return api._paused === true; },
    set paused(v) { api._paused = v; },
    _paused: false,
    state: st,
    ui: uiSys,
    drops,
    rooms,
    door,
    dungeon: {
      key: world.roomA.handle.key,
      update(dt, t) {
        if (room === 0 && world.roomA.handle.update) world.roomA.handle.update(dt, t);
        if (room === 1 && roomB && roomB.handle.update) roomB.handle.update(dt, t);
      },
    },
    clampHero(p) {
      const lim = 6.35;
      const DOOR_IN = 6.35, DOOR_OUT = 7.65;
      if (p.z <= DOOR_IN) {
        p.x = Math.max(-lim, Math.min(lim, p.x));
        p.z = Math.max(-lim, Math.min(lim, p.z));
        if (!st.cleared[0]) p.z = Math.min(p.z, 6.2);
      } else if (p.z < DOOR_OUT) {
        if (Math.abs(p.x) > 1.05) {
          p.z = DOOR_IN;
          p.x = Math.max(-lim, Math.min(lim, p.x));
          if (!st.cleared[0]) p.z = Math.min(p.z, 6.2);
        } else {
          p.x = Math.max(-1.05, Math.min(1.05, p.x));
          p.z = Math.max(DOOR_IN, Math.min(DOOR_OUT, p.z));
          if (!st.cleared[0]) p.z = Math.min(p.z, 6.2);
        }
      } else {
        p.x = Math.max(-lim, Math.min(lim, p.x));
        p.z = Math.max(DOOR_OUT, Math.min(DOOR2_LIM, p.z));
      }
    },
    heroDamage() {
      const s = statsOf(st);
      return Math.round(s.atk * (1 + (hero.boostT > 0 ? hero.boostMul : 0)));
    },
    mitigate(n) {
      const s = statsOf(st);
      let dmg = Math.max(1, n - Math.floor(s.def * 0.35));
      if (hero.guardBlend > 0.5) dmg = Math.max(1, Math.round(dmg * 0.3));
      return dmg;
    },
    canAttack() { return hero.dodgeT <= 0 && hero.guardBlend < 0.45; },
    onEnemyHit(e, dmg) {
      if (e.dead > 0) return;
      const frac = dmg / Math.max(1, e.maxHp);
      const style = frac > 0.3 ? REACT_STYLES[2] : (frac > 0.18 ? REACT_STYLES[1] : REACT_STYLES[0]);
      const dir = new THREE.Vector3().subVectors(e.root.position, hero.root.position);
      dir.y = 0;
      if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
      dir.normalize();
      e.react = { style, t: 0.3, dir };
      e.current = null;
      fadeTo(e, 'Hit_Chest', { loop: false, fade: 0.05, speed: style.speed, clampEnd: true });
      e.stun = style.stun;
    },
    onEnemyKilled(e) {
      st.kills++;
      spawnDrop('gold', e.root.position, { amount: 6 + Math.floor(Math.random() * 8) + e.room * 5 });
      const r = Math.random();
      if (r < 0.3) {
        const id = Math.random() < 0.55 ? 'potion_hp' : 'potion_atk';
        spawnDrop('potion', e.root.position, { id, tint: id === 'potion_hp' ? 0xe45c4c : 0xc5e04a });
      } else if (r < 0.5) {
        const isW = Math.random() < 0.5;
        const cur = isW ? st.weapon : st.armour;
        const maxT = (isW ? WEAPONS.length : ARMOURS.length) - 1;
        let tier = Math.min(maxT, cur + (Math.random() < 0.6 ? 1 : 0));
        if (tier === 0) tier = Math.min(maxT, 1);
        const id = isW ? WEAPONS[tier].id : ARMOURS[tier].id;
        spawnDrop('gear', e.root.position, { id, tier, tint: isW ? WEAPONS[tier].tint : ARMOURS[tier].aura });
      }
      const gained = addXp(st, 12 + e.room * 8);
      if (gained > 0) {
        hero.maxHp = statsOf(st).hpMax;
        hero.hp = hero.maxHp;
        uiSys.setLevel(st.level);
        uiSys.toast(`⭐ المستوى ${st.level} — صحتك ${Math.round(hero.maxHp)}`);
        burst(hero.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 30, 0xffd24a, 3);
      }
      checkClear(e.room);
      save();
    },
    onHeroHit() {
      hero.react = 0.35;
      hero.reactDir.set(-Math.sin(hero.yaw), 0, -Math.cos(hero.yaw));
      if (hero.guardBlend > 0.5) burst(hero.root.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 12, 0xffffff, 2);
    },
    onStart() {
      uiSys.toast(st.level > 1 || st.gold > 0 ? `رجعت — المستوى ${st.level} · ${st.gold} ذهب` : 'المقام الذهبي في الغرفة الأولى يبيع ويرقّي');
    },
    update(dt) {
      if (dt <= 0) return;
      const t = performance.now() / 1000;

      hero.guardBlend += ((hero.guard ? 1 : 0) - hero.guardBlend) * Math.min(1, 12 * dt);
      if (hero.guardBlend > 0.02) applyGuard(hero.bones, hero.guardBlend);

      if (hero.dodgeT > 0) {
        hero.dodgeT -= dt;
        hero.root.position.addScaledVector(hero.dodgeDir, 11 * dt);
        api.clampHero(hero.root.position);
        hero.root.rotation.y = hero.dodgeYaw;
        fadeTo(hero, 'Walk_Loop', { fade: 0.05, speed: 2.4 });
        hero.model.rotation.x = -0.18;
        if (hero.dodgeT <= 0) hero.model.rotation.x = 0;
      }
      if (hero.react > 0) {
        hero.react -= dt;
        hero.root.position.addScaledVector(hero.reactDir, -0.9 * dt);
        hero.model.rotation.z = 0.12 * Math.min(1, hero.react / 0.35);
        if (hero.react <= 0) hero.model.rotation.z = 0;
      }
      if (hero.boostT > 0) {
        hero.boostT -= dt;
        if (hero.boostT <= 0) { hero.boostMul = 0; uiSys.toast('خلصت جرعة القوة'); }
      }

      for (const w of world.walls) {
        const side = (camera.position.x - w.x) * w.nx + (camera.position.z - w.z) * w.nz;
        const want = side > 0.3 ? 0.45 : 1;
        w.op = w.op + (want - w.op) * Math.min(1, 7 * dt);
        if (w.mat) { w.mat.opacity = w.op; w.mat.depthWrite = w.op > 0.9; }
        w.mesh.visible = w.op > 0.06;
      }

      aura.material.opacity = armour(st.armour).def > 0 ? 0.45 + 0.15 * Math.sin(t * 2.2) : 0;
      aura.scale.setScalar(1 + 0.03 * Math.sin(t * 2.2));

      for (const e of enemies) {
        if (e.react && e.react.t > 0) {
          e.react.t -= dt;
          e.root.position.addScaledVector(e.react.dir, e.react.style.push * dt * 3.2);
          if (e.bones && e.bones.neck_01) {
            const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), e.react.style.head * (e.react.t / 0.3));
            e.bones.neck_01.quaternion.multiply(q);
          }
          if (e.react.t <= 0) e.react = null;
        }
      }

      // soft separation: enemies ease apart instead of stacking, and none of
      // them may stand inside the hero. Purely positional, no impulses, so
      // there is no rubber-banding; the room clamp runs after it.
      for (let i = 0; i < enemies.length; i++) {
        const a = enemies[i];
        if (a.room !== room || a.dead > 0) continue;
        const pa = a.root.position;
        for (let j = i + 1; j < enemies.length; j++) {
          const b2 = enemies[j];
          if (b2.room !== room || b2.dead > 0) continue;
          const pb = b2.root.position;
          let dx = pb.x - pa.x, dz = pb.z - pa.z;
          let d = Math.hypot(dx, dz);
          if (d > KEEP_CLEAR || d < 1e-4) {
            if (d < 1e-4) { dx = 0.01; dz = 0.01; d = 0.014; }
            else continue;
          }
          const push = Math.min((KEEP_CLEAR - d) * 0.5, 4 * dt);
          const nx = dx / d, nz = dz / d;
          pa.x -= nx * push; pa.z -= nz * push;
          pb.x += nx * push; pb.z += nz * push;
        }
        let hx = pa.x - hero.root.position.x;
        let hz = pa.z - hero.root.position.z;
        const hd = Math.hypot(hx, hz);
        if (hd < BODY_CLEAR && hd > 1e-4) {
          const push = Math.min(BODY_CLEAR - hd, 3 * dt);
          pa.x += (hx / hd) * push;
          pa.z += (hz / hd) * push;
        }
        clampToRoom(pa, a.room, st.cleared[0]);
      }
      for (const e of enemies) {
        if (e.room !== room || e.dead > 0) continue;
        clampToRoom(e.root.position, e.room, st.cleared[0]);
      }

      for (let i = drops.length - 1; i >= 0; i--) {
        const d = drops[i];
        d.t += dt;
        d.mesh.rotation.y += dt * 2.4;
        d.mesh.position.y = d.base + Math.sin(d.t * 3) * 0.08;
        const dp = new THREE.Vector3().subVectors(hero.root.position, d.mesh.position);
        dp.y = 0;
        const dist = dp.length();
        if (dist < 2.6 && hero.dodgeT <= 0) {
          dp.normalize();
          d.mesh.position.addScaledVector(dp, (2.6 - dist) * 3.4 * dt);
        }
        if (dist < 1.05) {
          scene.remove(d.mesh);
          drops.splice(i, 1);
          pickup(d);
        } else if (d.t > 45) {
          scene.remove(d.mesh);
          drops.splice(i, 1);
        }
      }

      const want = st.cleared[0] ? 1 : 0;
      door.open += (want - door.open) * Math.min(1, 2.4 * dt);
      door.slab.position.y = 1.75 + door.open * 3.4;
      door.rune.material.opacity = 0.55 * (1 - door.open);

      shrine.coin.rotation.z += dt * 1.6;
      shrine.halo.material.opacity = 0.6 + 0.25 * Math.sin(t * 3);
      const near = nearShrine();
      if (near && !shrineLatch && !uiSys.isOpen()) { shrineLatch = true; uiSys.show('shop'); }
      if (!near) shrineLatch = false;

      const z = hero.root.position.z;
      const want2 = z >= 7.0 ? 1 : 0;
      if (z > 2.5) ensureRoomB();
      if (world.roomA.group) world.roomA.group.visible = z < 9.5;
      if (roomB && roomB.group) roomB.group.visible = z > 5.0;
      if (want2 !== room) {
        setRoom(want2);
        uiSys.toast(want2 === 1 ? 'الغرفة الثانية · الأعداء أقوى' : 'الغرفة الأولى');
        burst(hero.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 18, 0xffd24a, 2.5);
      }

      saveTimer += dt;
      if (saveTimer > 8) save();
    },
    probe() {
      const live = enemies.filter((e) => e.room === room && e.dead <= 0);
      let minHero = 99, minPair = 99;
      for (const e of live) {
        minHero = Math.min(minHero, Math.hypot(e.root.position.x - hero.root.position.x, e.root.position.z - hero.root.position.z));
        for (const o of live) {
          if (o === e) continue;
          minPair = Math.min(minPair, Math.hypot(e.root.position.x - o.root.position.x, e.root.position.z - o.root.position.z));
        }
      }
      return {
        minHero: +minHero.toFixed(2), minPair: +minPair.toFixed(2),
        room, gold: st.gold, level: st.level, xp: st.xp,
        weapon: st.weapon, armour: st.armour, bag: st.bag.length,
        hp: Math.round(hero.hp), hpMax: hero.maxHp,
        cleared: st.cleared.slice(), drops: drops.length, paused: api.paused,
        open: uiSys.open(), guard: +hero.guardBlend.toFixed(2), dodge: +hero.dodgeT.toFixed(2),
        enemiesAlive: enemies.filter((e) => e.room === room && e.dead <= 0 && e.hp > 0).length,
        doorOpen: +door.open.toFixed(2), pos: hero.root.position.toArray().map((v) => +v.toFixed(2)),
      };
    },
    debug: {
      give(n) { st.gold += n; uiSys.setGold(st.gold); save(); uiSys.refresh(); },
      killRoom() {
        for (const e of enemies) {
          if (e.room !== room || e.dead > 0) continue;
          e.hp = 1;
          api.onEnemyKilled(e);
          e.hp = 0; e.dead = 2.2; e.respawn = 7;
          fadeTo(e, 'Death01', { loop: false, fade: 0.1, speed: 1, clampEnd: true });
        }
      },
      clearRoom() { st.cleared[0] = true; save(); },
      teleport(x, z) { hero.root.position.set(x, 0, z); },
      hurt(n) { hero.hp = Math.max(1, hero.hp - n); },
      openShop() { uiSys.show('shop'); },
      openBag() { uiSys.show('inv'); },
      wipe() { st.gold = 0; st.level = 1; st.weapon = 0; st.armour = 0; st.bag = []; st.cleared = [false, false]; save(); },
    },
  };

  window.__sys = api;
  window.__probe = () => api.probe();
  return api;
}
