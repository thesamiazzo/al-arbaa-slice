// Load the rigged characters (Quaternius) and rebuild the animation clips
// that were extracted from the Universal Animation Library at build time.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HERO_B64, ORC_B64, ANIMS } from './assets.js';

function b64ToBuffer(b64) {
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function f32(b64, count) {
  const bin = atob(b64);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    out[i] = new DataView(
      Uint8Array.from([bin.charCodeAt(o), bin.charCodeAt(o + 1), bin.charCodeAt(o + 2), bin.charCodeAt(o + 3)]).buffer
    ).getFloat32(0, true);
  }
  return out;
}

function fastF32(b64, count) {
  const bin = atob(b64);
  const bytes = new Uint8Array(count * 4);
  for (let i = 0; i < count * 4; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

export function loadGLB(b64) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(b64ToBuffer(b64), '', resolve, reject);
  });
}

export function buildClips() {
  const clips = {};
  for (const name in ANIMS) {
    const src = ANIMS[name];
    const tracks = [];
    for (const t of src.tracks) {
      const times = fastF32(t.t, t.c);
      const values = fastF32(t.v, t.c * t.k);
      if (t.p === 'rotation') {
        tracks.push(new THREE.QuaternionKeyframeTrack(t.n + '.quaternion', times, values));
      } else if (t.p === 'translation') {
        tracks.push(new THREE.VectorKeyframeTrack(t.n + '.position', times, values));
      }
    }
    clips[name] = new THREE.AnimationClip(name, src.dur, tracks);
  }
  return clips;
}

export function makeSpear() {
  const g = new THREE.Group();
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2e, roughness: 0.85, metalness: 0.05 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9b45a, roughness: 0.28, metalness: 0.95 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0xcfd6dd, roughness: 0.22, metalness: 1 });

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 1.9, 8), shaftMat);
  shaft.position.y = 0.55;
  g.add(shaft);

  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.062, 0.34, 8), steelMat);
  tip.position.y = 1.66;
  g.add(tip);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.09, 8), goldMat);
  collar.position.y = 1.47;
  g.add(collar);

  const butt = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.12, 8), goldMat);
  butt.position.y = -0.4;
  butt.rotation.x = Math.PI;
  g.add(butt);

  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return g;
}

// ---- armour pieces, parented to bones so they follow the animation ----
function boneDir(bone) {
  let child = bone.children.find((c) => c.isBone);
  if (!child) child = bone.children.find((c) => c.position && c.position.lengthSq() > 1e-6);
  if (!child) return new THREE.Vector3(0, 1, 0);
  return child.position.clone().normalize();
}

function along(bone, mesh, offset = 0.5) {
  const dir = boneDir(bone);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  mesh.quaternion.copy(q);
  mesh.position.copy(dir).multiplyScalar(offset);
  bone.add(mesh);
  return mesh;
}

export function dressHero(model) {
  const gold = new THREE.MeshStandardMaterial({ color: 0xf0cf7a, roughness: 0.24, metalness: 1.0 });
  const darkGold = new THREE.MeshStandardMaterial({ color: 0xb98f38, roughness: 0.34, metalness: 1.0 });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x8e2328, roughness: 0.85, metalness: 0.0, side: THREE.DoubleSide });
  const leather = new THREE.MeshStandardMaterial({ color: 0x53381f, roughness: 0.9, metalness: 0.02 });

  const add = (boneName, mesh, offset) => {
    const b = model.getObjectByName(boneName);
    if (!b) return null;
    if (offset === undefined) b.add(mesh); else along(b, mesh, offset);
    mesh.castShadow = true;
    return mesh;
  };

  // tunic
  const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.165, 0.42, 12, 1, true), cloth);
  tunic.scale.z = 0.82;
  add('spine_02', tunic, 0.02);

  // leather chest band + gold buckle
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.165, 0.1, 12, 1, true), leather);
  band.scale.z = 0.8;
  add('spine_02', band, 0.06);

  // belt
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 6, 16), darkGold);
  belt.rotation.x = Math.PI / 2;
  add('pelvis', belt, 0.1);

  // tassets: short plates hanging off the belt
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.2, 0.03), i % 2 ? cloth : leather);
    plate.position.set(Math.sin(a) * 0.15, 0.02, Math.cos(a) * 0.13);
    plate.rotation.y = a;
    plate.rotation.x = Math.sin(a) * 0.12;
    add('pelvis', plate);
  }

  for (const s of ['l', 'r']) {
    const pauld = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), gold);
    pauld.scale.set(1.35, 0.85, 1.2);
    add(`upperarm_${s}`, pauld, 0.01);

    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.17, 8), gold);
    add(`lowerarm_${s}`, br, 0.55);

    const gr = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.082, 0.24, 8), darkGold);
    add(`calf_${s}`, gr, 0.55);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.2), leather);
    boot.position.set(0, 0.015, 0.045);
    add(`foot_${s}`, boot);
  }
  return model;
}

// put the spear in the right hand, pointing up and slightly forward
export function attachSpear(model, spear) {
  const hand = model.getObjectByName('hand_r');
  if (!hand) { model.add(spear); return; }
  model.updateMatrixWorld(true);
  const hq = new THREE.Quaternion();
  hand.getWorldQuaternion(hq);
  const dir = new THREE.Vector3(0.12, 0.92, 0.38).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  spear.quaternion.copy(hq.clone().invert().multiply(q));
  spear.position.set(0, 0, 0);
  hand.add(spear);
}


// A simple knight's helm, built from primitives, parented to the head bone.
export function makeHelmet() {
  const steel = new THREE.MeshStandardMaterial({ color: 0x8e979e, roughness: 0.38, metalness: 0.85 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f33, roughness: 0.6, metalness: 0.6 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe8c46a, roughness: 0.3, metalness: 1.0 });
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), steel);
  dome.scale.set(1.0, 1.08, 1.12);
  g.add(dome);
  const brim = new THREE.Mesh(new THREE.TorusGeometry(0.104, 0.011, 6, 18), gold);
  brim.rotation.x = Math.PI / 2;
  brim.position.y = -0.012;
  g.add(brim);
  const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.075, 0.02), steel);
  nasal.position.set(0, -0.045, 0.098);
  g.add(nasal);
  const crest = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.05, 0.16), gold);
  crest.position.set(0, 0.075, -0.01);
  g.add(crest);
  const cheekL = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), dark);
  cheekL.scale.set(1, 1.2, 1);
  cheekL.position.set(0.052, -0.055, 0.02);
  g.add(cheekL);
  const cheekR = cheekL.clone();
  cheekR.position.x = -0.052;
  g.add(cheekR);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

export function makeSword() {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.22, metalness: 1 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xd9b45a, roughness: 0.3, metalness: 0.95 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x53331f, roughness: 0.85, metalness: 0.05 });

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.2, 8), grip);
  handle.position.y = 0.1;
  g.add(handle);
  const pommel = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), gold);
  pommel.position.y = -0.005;
  g.add(pommel);
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.035, 0.055), gold);
  guard.position.y = 0.21;
  g.add(guard);
  const blade = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.045, 0.92, 4), steel);
  blade.position.y = 0.68;
  blade.rotation.y = Math.PI / 4;
  blade.scale.z = 0.35;
  g.add(blade);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.14, 4), steel);
  tip.position.y = 1.2;
  tip.rotation.y = Math.PI / 4;
  tip.scale.z = 0.35;
  g.add(tip);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}
