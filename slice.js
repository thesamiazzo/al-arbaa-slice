// Vertical slice: gold knight, one dungeon, isometric camera, combat.
import * as THREE from 'three';
import { clone as skClone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildDungeon } from './dungeon.js';
import { Sound } from './audio.js';
import { Cinema } from './cinema.js';
import { installSystems } from './systems.js';
import { createUI } from './ui.js';
import { loadGLB, buildClips, makeSpear, makeHelmet, makeSword } from './characters.js';
import { KNIGHT_B64, BRUTE_B64 } from './assets.js';
import { clamp, damp } from './util.js';


// A skinned mesh with no usable skin attributes makes three's frustum culling
// throw while computing a bounding sphere, which kills the frame. Fall back to a
// coarse sphere instead of letting one bad mesh stop the render.
{
  const _cbs = THREE.SkinnedMesh.prototype.computeBoundingSphere;
  THREE.SkinnedMesh.prototype.computeBoundingSphere = function () {
    try {
      _cbs.call(this);
    } catch (e) {
      if (!this.geometry.boundingSphere) {
        this.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
      }
    }
  };
}

const MODEL_FACING = 0;
const app = document.getElementById('app');
const canvas = document.getElementById('c');

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.info.autoReset = false;

const scene = new THREE.Scene();
{
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x1b2430);
  const mk = (c, i, p, sc) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: c }));
    m.material.color.multiplyScalar(i);
    m.position.set(...p); m.scale.set(...sc); m.lookAt(0, 0, 0);
    envScene.add(m);
  };
  mk(0xffb066, 6, [3, 4, 2], [3, 3, 1]);
  mk(0x6f9bd8, 3, [-4, 3, -3], [4, 4, 1]);
  mk(0xffffff, 1.2, [0, 8, 0], [8, 8, 1]);
  scene.environment = pmrem.fromScene(envScene, 0.05).texture;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();
}
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);

window.__scene = scene; window.__camera = camera;
const sound = new Sound();
const ui = createUI(app, { heroName: 'الفارس الذهبي', monsterName: 'غول الكهف', hint: 'حرّك بالعصا · اضغط اهجم' });

let dungeon = null;
let systems = null;
let heroGltf = null, heroTemplate = null, clipsRef = null;
let hero = null;
const enemies = [];
let started = false;

// ---------------- camera distance setting (pinch / wheel / +-)
const CAM_KEY = 'arbaa.slice.isoDist';
const CAM_MIN = 6, CAM_MAX = 24, CAM_DEFAULT = 8.5;
function loadDist() {
  try {
    const v = parseFloat(localStorage.getItem(CAM_KEY));
    if (isFinite(v)) return clamp(v, CAM_MIN, CAM_MAX);
  } catch (e) {}
  return CAM_DEFAULT;
}
let camDist = loadDist();
let camDistNow = camDist;
function setCamDist(v) {
  const nv = clamp(v, CAM_MIN, CAM_MAX);
  if (Math.abs(nv - camDist) < 0.001) return;
  camDist = nv;
  try { localStorage.setItem(CAM_KEY, camDist.toFixed(2)); } catch (e) {}
  window.__camDist = camDist;
}
window.__camDist = camDist;
const CAM_YAW = 0.62;
const CAM_PITCH = 0.7;

let pinchSpan = 0, pinchBase = 0;
const span = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
window.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { pinchSpan = span(e.touches); pinchBase = camDist; } }, { passive: true });
window.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2 && pinchSpan > 0) {
    const s = span(e.touches);
    if (s > 10) setCamDist(pinchBase * (pinchSpan / s));
    if (e.cancelable) e.preventDefault();
  }
}, { passive: false });
window.addEventListener('touchend', (e) => { if (e.touches.length < 2) pinchSpan = 0; }, { passive: true });
window.addEventListener('wheel', (e) => setCamDist(camDist * (1 + e.deltaY * 0.0012)), { passive: true });
window.addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') setCamDist(camDist - 1.2);
  if (e.key === '-' || e.key === '_') setCamDist(camDist + 1.2);
});

// ---------------- particles
const P_MAX = 200;
const pPos = new Float32Array(P_MAX * 3);
const pCol = new Float32Array(P_MAX * 3);
const pVel = new Float32Array(P_MAX * 3);
const pLife = new Float32Array(P_MAX);
let pHead = 0;
const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));
function sparkTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, 'rgba(255,220,150,0.85)');
  grd.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const sparks = new THREE.Points(pGeo, new THREE.PointsMaterial({
  size: 0.34, map: sparkTex(), vertexColors: true, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
}));
sparks.frustumCulled = false;
scene.add(sparks);
for (let i = 0; i < P_MAX; i++) pPos[i * 3 + 1] = -999;

function burst(pos, n, color, speed) {
  const c = new THREE.Color(color);
  for (let k = 0; k < n; k++) {
    const i = pHead; pHead = (pHead + 1) % P_MAX;
    pPos[i * 3] = pos.x; pPos[i * 3 + 1] = pos.y; pPos[i * 3 + 2] = pos.z;
    const th = Math.random() * 6.283, ph = Math.acos(2 * Math.random() - 1);
    const s = speed * (0.4 + Math.random() * 0.8);
    pVel[i * 3] = Math.sin(ph) * Math.cos(th) * s;
    pVel[i * 3 + 1] = Math.abs(Math.cos(ph)) * s + 1.4;
    pVel[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * s;
    pCol[i * 3] = c.r; pCol[i * 3 + 1] = c.g; pCol[i * 3 + 2] = c.b;
    pLife[i] = 0.4 + Math.random() * 0.4;
  }
  pGeo.attributes.color.needsUpdate = true;
}

function updateSparks(dt) {
  let dirty = false;
  for (let i = 0; i < P_MAX; i++) {
    if (pLife[i] <= 0) continue;
    pLife[i] -= dt;
    pVel[i * 3 + 1] -= 10 * dt;
    pPos[i * 3] += pVel[i * 3] * dt;
    pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt;
    pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
    if (pLife[i] <= 0) pPos[i * 3 + 1] = -999;
    dirty = true;
  }
  if (dirty) pGeo.attributes.position.needsUpdate = true;
}

// ---------------- helpers
let shake = 0;
function shortestAngle(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function fadeTo(e, name, opts = {}) {
  const { fade = 0.2, loop = true, speed = 1, clampEnd = false } = opts;
  const next = e.actions[name];
  if (!next) return null;
  if (e.current === next && loop) { next.timeScale = speed; return next; }
  next.reset();
  next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  next.clampWhenFinished = clampEnd;
  next.timeScale = speed;
  next.enabled = true;
  next.setEffectiveWeight(1);
  next.fadeIn(fade);
  next.play();
  if (e.current && e.current !== next) e.current.fadeOut(fade);
  e.current = next;
  return next;
}

function goldMaterial(src) {
  const base = src && src.clone ? src.clone() : new THREE.MeshStandardMaterial();
  const name = (src && src.name) || '';
  const gold = base;
  gold.color = new THREE.Color(0xf0cf82);
  gold.metalness = 0.72;
  gold.roughness = 0.34;
  gold.envMapIntensity = 1.35;
  const steel = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.25, metalness: 1.0 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x4a3120, roughness: 0.9, metalness: 0.05 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc98f63, roughness: 0.8, metalness: 0.0 });
  if (/Eye/i.test(name)) return new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.4 });
  return gold;
}

function darkMaterial(src) {
  const base = src && src.clone ? src.clone() : new THREE.MeshStandardMaterial();
  const nm = (src && src.name) || '';
  if (/Eye|Brow/i.test(nm)) {
    base.color = new THREE.Color(0xff6a30);
    base.emissive = new THREE.Color(0xb02a00);
    base.emissiveIntensity = 1.5;
    base.metalness = 0.0;
    base.roughness = 0.45;
    return base;
  }
  base.color = new THREE.Color(0x2f3a44);
  base.metalness = 0.78;
  base.roughness = 0.42;
  base.envMapIntensity = 1.1;
  return base;
}

// ---------------- load
function setLoad(txt, pct) {
  const l = document.getElementById('loadtxt');
  const bar = document.getElementById('loadbar');
  if (l) l.textContent = txt;
  if (bar) bar.style.width = `${pct}%`;
}

async function load() {
  setLoad('نبني الكهف…', 15);
  dungeon = null; // rooms are built by the systems module: two rooms, corridor, door
  await new Promise((r) => setTimeout(r, 20));

  setLoad('نحمّل الفارس…', 45);
  const knightGltf = await loadGLB(KNIGHT_B64);
  setLoad('نركّب الحركات…', 75);
  const clips = buildClips();

  const kRoot = new THREE.Group();
  const kModel = knightGltf.scene;
  kModel.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      o.material = goldMaterial(o.material);
    }
  });
  kRoot.add(kModel);
  // Enemies must be cloned from a model that art has NOT decorated: art mounts
  // skinned props on the hero's bones, and a clone of those props has no
  // skeleton of its own, which throws inside three's scene traverse.
  heroTemplate = skClone(kModel);
  const kMixer = new THREE.AnimationMixer(kModel);
  const kActions = {};
  for (const n in clips) kActions[n] = kMixer.clipAction(clips[n]);

  kActions['Idle_Loop'].play();
  kMixer.update(0.4);
  kModel.updateMatrixWorld(true);
  const headBone = kModel.getObjectByName('Head');
  if (headBone) {
    const helm = makeHelmet();
    helm.position.set(0, 0.085, 0.012);
    headBone.add(helm);
  }
  const handBone = kModel.getObjectByName('hand_r');
  window.__heroModel = kModel;
  if (handBone) {
    const sword = makeSword();
    sword.name = 'sword';
    sword.scale.setScalar(1.0);
    sword.rotation.set(Math.PI * 0.5, 0, 0);
    sword.position.set(0, 0.02, 0);
    handBone.add(sword);
  }
  kActions['Idle_Loop'].stop();
  kMixer.update(0);

  // carried light: low and behind the hero, so it lights the floor and the wall
  // instead of blowing out the helmet from directly above the head
  const torch = new THREE.PointLight(0xffc078, 9, 13, 2);
  torch.position.set(0.18, 1.05, -0.42);
  kRoot.add(torch);
  kRoot.position.set(0, 0, 0);
  scene.add(kRoot);
  hero = { root: kRoot, model: kModel, mixer: kMixer, actions: kActions, current: null, speed: 0, yaw: Math.PI, hp: 100, maxHp: 100, attacking: 0, attackHit: false, invuln: 0, stepDist: 0 };

  heroGltf = knightGltf;
  clipsRef = clips;
  // ---- enemies are spawned per room by the systems module
  systems = installSystems({
    scene, renderer, camera, hero, enemies, ui, sound, buildDungeon,
    spawnEnemy, fadeTo, burst, camYaw: () => CAM_YAW,
  });
  dungeon = systems.dungeon;
  relaxSkinned(scene);

  window.__ready = true;
  if (window.__art && window.__art.boot) window.__art.boot();
  relaxSkinned(scene);
  // opening film: it drives the camera and holds the enemies until it ends.
  // Test and debug URLs skip it, otherwise it keeps the camera and the gameplay
  // camera never takes over.
  const qs = new URLSearchParams(location.search);
  if (qs.has('auto') || qs.has('nointro')) {
    if (Cinema.attached && Cinema._finish) Cinema._finish(true);
  } else {
    Cinema.attach({ camera, hero, enemies, sound, onFinish: begin });
  }
  window.__hero = hero;
  window.__enemies = enemies;
  if (new URLSearchParams(location.search).has('auto')) begin();
}

function begin() {
  if (systems) systems.onStart();
  if (started) return;
  started = true;
  try { sound.init(); } catch (e) {}
  const ov = document.getElementById('overlay');
  ov.classList.add('gone');
  setTimeout(() => ov.remove(), 700);
  ui.onMute(() => sound.setMuted(!sound.muted));
}


// Skinned props mounted by art.js carry no bounding sphere of their own, and the
// renderer's culling path tries to build one from bone data, which throws. Turn
// culling off for every skinned mesh once the scene is assembled.
function relaxSkinned(root) {
  root.traverse((o) => { if (o.isSkinnedMesh) o.frustumCulled = false; });
}

// ---------------- combat
function heroAttack() {
  if (!hero || hero.attacking > 0 || (systems && !systems.canAttack())) return;
  hero.attacking = 0.8;
  hero.attackHit = false;
  fadeTo(hero, 'Sword_Attack', { loop: false, fade: 0.08, speed: 1.7, clampEnd: true });
  sound.strike();
}

function damageEnemy(e, dmg) {
  if (e.dead > 0) return;
  e.hp -= dmg;
  const at = e.root.position.clone().add(new THREE.Vector3(0, 1.1, 0));
  burst(at, 18, 0xffd479, 5);
  shake = Math.min(0.5, shake + 0.28);
  sound.hit();
  const p = e.root.position.clone().project(camera);
  ui.damage((p.x * 0.5 + 0.5) * window.innerWidth, (-p.y * 0.5 + 0.5) * window.innerHeight, `-${dmg}`, 'crit');
  if (e.hp <= 0) {
    e.hp = 0;
    e.dead = 2.2;
    e.respawn = 7;
    fadeTo(e, 'Death01', { loop: false, fade: 0.1, speed: 1, clampEnd: true });
    sound.death();
    burst(at, 30, 0x9a6bff, 4.5);
    if (systems) systems.onEnemyKilled(e);
  } else if (systems) {
    systems.onEnemyHit(e, dmg);
  } else {
    fadeTo(e, 'Hit_Chest', { loop: false, fade: 0.06, speed: 1.6, clampEnd: true });
    e.stun = 0.35;
  }
}

function damageHero(dmg) {
  if (!hero || hero.invuln > 0) return;
  if (systems) dmg = systems.mitigate(dmg);
  hero.hp = Math.max(0, hero.hp - dmg);
  if (systems) systems.onHeroHit();
  hero.invuln = 0.7;
  shake = Math.min(0.6, shake + 0.35);
  sound.hurt();
  ui.damage(window.innerWidth / 2, window.innerHeight * 0.58, `-${dmg}`, 'hurt');
  document.body.classList.add('flash');
  setTimeout(() => document.body.classList.remove('flash'), 150);
  if (hero.hp <= 0) { hero.hp = hero.maxHp; hero.root.position.set(0, 0, systems && systems.room === 1 ? 17 : 0); hero.invuln = 2.5; }
}


// enemy factory: same body, same clips, tinted dark. Rooms are assigned by the
// systems module, which owns spawning and per-room stats.
function spawnEnemy(x, z, room, cfg) {
  if (!heroTemplate || !clipsRef) return null;
  const eRoot = new THREE.Group();
  const eModel = skClone(heroTemplate);
  eModel.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      o.material = darkMaterial(o.material);
    }
  });
  const esw = eModel.getObjectByName('sword');
  if (esw) esw.visible = false;
  eRoot.add(eModel);
  eRoot.scale.setScalar(1.3);
  const eMixer = new THREE.AnimationMixer(eModel);
  const eActions = {};
  for (const n in clipsRef) eActions[n] = eMixer.clipAction(clipsRef[n]);
  eRoot.position.set(x, 0, z);
  scene.add(eRoot);
  const e = {
    root: eRoot, model: eModel, mixer: eMixer, actions: eActions, current: null,
    hp: cfg.hp, maxHp: cfg.hp, yaw: 0, cooldown: 1 + Math.random() * 1.4, dead: 0, respawn: 0,
    home: new THREE.Vector3(x, 0, z), attacking: 0, attackHit: false, stun: 0, room, cfg,
  };
  enemies.push(e);
  return e;
}

// ---------------- loop
const clock = new THREE.Clock();
const camPos = new THREE.Vector3(0, 14, 20);
const camTarget = new THREE.Vector3(0, 1, 6);
let fps = 60, fpsFrames = 0, fpsTime = 0, lastFrame = performance.now();
const AUTO_QUALITY = !new URLSearchParams(location.search).has('shot');
let quality = 2, lowFor = 0, highFor = 0;
const bootAt = performance.now();

function tick() {
  renderer.info.reset();
  const rawReal = Math.max(0.0001, (performance.now() - lastFrame) / 1000);
  lastFrame = performance.now();
  const dt0 = Math.min(clock.getDelta(), 0.05);
  const dt = systems && systems.paused ? 0 : dt0;
  const t = clock.elapsedTime;
  const st = ui.state;

  let ix = st.x, iy = st.y;
  if (st.keys.has('KeyW') || st.keys.has('ArrowUp')) iy = 1;
  if (st.keys.has('KeyS') || st.keys.has('ArrowDown')) iy = -1;
  if (st.keys.has('KeyA') || st.keys.has('ArrowLeft')) ix = -1;
  if (st.keys.has('KeyD') || st.keys.has('ArrowRight')) ix = 1;
  const mag = Math.min(1, Math.hypot(ix, iy));
  if (st.attack) { st.attack = false; heroAttack(); }

  if (hero) {
    // camera-relative movement on the ground plane
    const fwd = new THREE.Vector3(-Math.sin(CAM_YAW), 0, -Math.cos(CAM_YAW)).normalize();
    const right = new THREE.Vector3(Math.cos(CAM_YAW), 0, -Math.sin(CAM_YAW)).normalize();
    const dir = new THREE.Vector3().addScaledVector(fwd, iy).addScaledVector(right, ix);
    if (dir.lengthSq() > 0.0001) dir.normalize();

    const targetSpeed = mag < 0.06 ? 0 : 3.4 * mag;
    hero.speed = damp(hero.speed, targetSpeed, 10, dt);
    if (hero.attacking > 0) hero.speed *= 0.2;
    if (mag > 0.06) hero.yaw += shortestAngle(hero.yaw, Math.atan2(dir.x, dir.z)) * Math.min(1, 14 * dt);
    hero.root.rotation.y = hero.yaw + MODEL_FACING;
    if (hero.speed > 0.02) {
      hero.root.position.addScaledVector(dir, hero.speed * dt);
      const p = hero.root.position;
      if (systems) systems.clampHero(p); else { p.x = clamp(p.x, -20, 20); p.z = clamp(p.z, -20, 20); }
      hero.stepDist += hero.speed * dt;
      if (hero.stepDist > 1.1) { hero.stepDist = 0; sound.footstep(false); }
    }
    if (hero.attacking > 0) {
      hero.attacking -= dt;
      if (!hero.attackHit && hero.attacking < 0.5) {
        hero.attackHit = true;
        for (const e of enemies) {
          if (e.dead > 0) continue;
          const d = new THREE.Vector3().subVectors(e.root.position, hero.root.position);
          const dist = d.length();
          const facing = new THREE.Vector3(Math.sin(hero.yaw), 0, Math.cos(hero.yaw));
          if (dist < 3.2 && d.normalize().dot(facing) > 0.2) damageEnemy(e, systems ? systems.heroDamage() : 16 + Math.floor(Math.random() * 8));
        }
      }
      if (hero.attacking <= 0) { hero.current = null; hero.attacking = 0; }
    } else if (hero.speed > 0.3) {
      fadeTo(hero, 'Walk_Loop', { fade: 0.18, speed: clamp(hero.speed / 2.6, 0.8, 1.5) });
    } else {
      fadeTo(hero, 'Idle_Loop', { fade: 0.25 });
    }
    if (hero.invuln > 0) hero.invuln -= dt;
    hero.mixer.update(dt);
    ui.setHp(hero.hp / hero.maxHp);
  }

  // ---------------- enemies
  for (const e of enemies) {
    if (systems && e.room !== undefined && e.room !== systems.room) {
      e.root.visible = false;
      continue;
    }
    if (e.dead <= 0) e.root.visible = true;
    if (e.dead > 0) {
      e.dead -= dt;
      e.mixer.update(dt * 0.9);
      if (e.dead <= 0) { e.root.visible = false; }
      e.respawn -= dt;
      if (e.respawn <= 0) {
        e.hp = e.maxHp; e.dead = 0; e.root.visible = true;
        e.root.position.copy(e.home); e.current = null;
        fadeTo(e, 'Idle_Loop', { fade: 0.2 });
        burst(e.root.position.clone().add(new THREE.Vector3(0, 1, 0)), 22, 0x8a6bff, 3.5);
      }
      continue;
    }
    if (!hero) continue;
    const toHero = new THREE.Vector3().subVectors(hero.root.position, e.root.position);
    const dist = toHero.length();
    e.yaw += shortestAngle(e.yaw, Math.atan2(toHero.x, toHero.z)) * Math.min(1, 6 * dt);
    e.root.rotation.y = e.yaw + MODEL_FACING;
    if (e.stun > 0) { e.stun -= dt; }
    else if (e.attacking > 0) {
      e.attacking -= dt;
      if (!e.attackHit && e.attacking < 0.35) {
        e.attackHit = true;
        if (dist < 2.6) damageHero(e.cfg ? e.cfg.dmgMin + Math.floor(Math.random() * (e.cfg.dmgMax - e.cfg.dmgMin + 1)) : 7 + Math.floor(Math.random() * 5));
      }
      if (e.attacking <= 0) e.current = null;
    } else if (dist < 9 && dist > 2.0) {
      e.root.position.addScaledVector(new THREE.Vector3(Math.sin(e.yaw), 0, Math.cos(e.yaw)), (e.cfg ? e.cfg.speed : 2.2) * dt);
      if (e.current !== e.actions['Walk_Loop']) fadeTo(e, 'Walk_Loop', { fade: 0.2, speed: 1.2 });
    } else if (dist <= 2.2) {
      if (e.cooldown <= 0) {
        e.cooldown = 2.2;
        e.attacking = 0.7;
        e.attackHit = false;
        fadeTo(e, 'Punch_Cross', { loop: false, fade: 0.1, speed: 1.2, clampEnd: true });
        sound.growl();
      } else if (e.current !== e.actions['Idle_Loop']) {
        fadeTo(e, 'Idle_Loop', { fade: 0.2 });
      }
    } else if (e.current !== e.actions['Idle_Loop']) {
      fadeTo(e, 'Idle_Loop', { fade: 0.25 });
    }
    e.cooldown = Math.max(0, e.cooldown - dt);
    e.mixer.update(dt);

    const head = e.root.position.clone().add(new THREE.Vector3(0, 2.4, 0));
    const proj = head.project(camera);
    const vis = proj.z < 1 && proj.x > -1.1 && proj.x < 1.1;
    if (vis && e === enemies[0]) {
      ui.placeMonsterBar((proj.x * 0.5 + 0.5) * window.innerWidth, (-proj.y * 0.5 + 0.5) * window.innerHeight, true);
      ui.setMonsterHp(e.hp / e.maxHp);
    }
  }

  // ---------------- isometric camera
  window.__camMode = Cinema.camera(dt) ? 'cine' : 'game';
  if (window.__camMode === 'cine') {
    // the opening film owns the camera
  } else if (hero) {
    camDistNow = damp(camDistNow, camDist, 4, dt);
    const h = Math.sin(CAM_PITCH) * camDistNow;
    const r = Math.cos(CAM_PITCH) * camDistNow;
    const want = new THREE.Vector3(
      hero.root.position.x + Math.sin(CAM_YAW) * r,
      h,
      hero.root.position.z + Math.cos(CAM_YAW) * r
    );
    camPos.x = damp(camPos.x, want.x, 6, dt);
    camPos.y = damp(camPos.y, want.y, 6, dt);
    camPos.z = damp(camPos.z, want.z, 6, dt);
    const lead = 1.9;
    camTarget.x = damp(camTarget.x, hero.root.position.x - Math.sin(CAM_YAW) * lead, 8, dt);
    camTarget.y = damp(camTarget.y, 1.5, 8, dt);
    camTarget.z = damp(camTarget.z, hero.root.position.z - Math.cos(CAM_YAW) * lead, 8, dt);
    camera.position.copy(camPos);
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.6;
      camera.position.y += (Math.random() - 0.5) * shake * 0.4;
      shake *= Math.pow(0.002, dt);
    }
    camera.lookAt(camTarget);
    if (dungeon) {
      dungeon.key.position.set(hero.root.position.x - 8, 16, hero.root.position.z + 6);
      dungeon.key.target.position.copy(hero.root.position);
      dungeon.key.target.updateMatrixWorld();
    }
  }

  updateSparks(dt);
  if (systems) systems.update(dt);
  if (dungeon) dungeon.update(dt, t);
  if (started) sound.tick();
  renderer.render(scene, camera);

  fpsFrames++;
  fpsTime += rawReal;
  if (fpsTime > 0.5) {
    fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    ui.setFps(fps);
    window.__perf = { fps, tris: renderer.info.render.triangles, calls: renderer.info.render.calls, quality, bytes: performance.getEntriesByType('resource').reduce((a, r) => a + (r.transferSize || 0), 0) + (performance.getEntriesByType('navigation')[0]?.transferSize || 0) };
    const warm = performance.now() - bootAt > 4000;
    if (AUTO_QUALITY && warm && fps < 40 && quality > 0) lowFor += 0.5; else lowFor = 0;
    if (AUTO_QUALITY && warm && fps > 55 && quality < 2) highFor += 0.5; else highFor = 0;
    if (lowFor >= 2 && quality > 0) {
      lowFor = 0; quality--;
      if (quality === 1) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      else { renderer.setPixelRatio(1); renderer.shadowMap.enabled = false; }
      renderer.setSize(window.innerWidth, window.innerHeight);
    } else if (highFor >= 4 && quality < 2) {
      highFor = 0; quality++;
      if (quality === 1) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
      else { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; }
      renderer.setSize(window.innerWidth, window.innerHeight);
    }
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.__shot = (o = {}) => {
  renderer.setAnimationLoop(null);
  if (o.camDist !== undefined) { camDist = o.camDist; camDistNow = o.camDist; }
  if (hero) {
    const hp = o.hero || [0, 6];
    hero.root.position.set(hp[0], 0, hp[1]);
    hero.yaw = o.heroYaw ?? Math.PI;
    hero.root.rotation.y = hero.yaw + MODEL_FACING;
    for (const k in hero.actions) hero.actions[k].stop();
    const a = hero.actions[o.action || 'Idle_Loop'];
    if (a) { a.reset(); a.play(); a.paused = true; a.time = o.time ?? 0.6; a.setEffectiveWeight(1); a.enabled = true; }
    hero.mixer.update(0);
  }
  if (enemies.length && o.enemy) {
    const e = enemies[0];
    e.root.position.set(o.enemy[0], 0, o.enemy[1]);
    e.yaw = o.enemyYaw ?? 0;
    e.root.rotation.y = e.yaw + MODEL_FACING;
    for (const k in e.actions) e.actions[k].stop();
    const a = e.actions[o.enemyAction || 'Idle_Loop'];
    if (a) { a.reset(); a.play(); a.paused = true; a.time = 0.6; a.setEffectiveWeight(1); a.enabled = true; }
    e.mixer.update(0);
  }
  camDistNow = camDist;
  const h = Math.sin(CAM_PITCH) * camDistNow, r = Math.cos(CAM_PITCH) * camDistNow;
  camPos.set(hero.root.position.x + Math.sin(CAM_YAW) * r, h, hero.root.position.z + Math.cos(CAM_YAW) * r);
  camTarget.set(hero.root.position.x - Math.sin(CAM_YAW) * 1.9, 1.5, hero.root.position.z - Math.cos(CAM_YAW) * 1.9);
  camera.position.copy(camPos);
  camera.lookAt(camTarget);
  if (o.sparks && o.sparkAt) burst(new THREE.Vector3(o.sparkAt[0], o.sparkAt[1], o.sparkAt[2]), 22, 0xffd479, 5);
  updateSparks(0.1);
  if (dungeon) dungeon.update(0.016, o.t ?? 3);
  renderer.render(scene, camera);
  return window.__perf = { tris: renderer.info.render.triangles, calls: renderer.info.render.calls, camDist };
};

renderer.setAnimationLoop(tick);
load().catch((e) => {
  console.error(e);
  setLoad('تعذّر التحميل', 100);
});
