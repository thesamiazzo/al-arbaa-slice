// A single dungeon room: stone floor, walls, pillars, braziers. All procedural.
import * as THREE from 'three';
import { mulberry32 } from './util.js';

function stoneTexture(size = 256, base = '#6a6357', dark = '#3c382f', light = '#8b8375') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const rnd = mulberry32(41);
  g.fillStyle = base;
  g.fillRect(0, 0, size, size);
  const tiles = 4, step = size / tiles;
  for (let y = 0; y < tiles; y++) {
    for (let x = 0; x < tiles; x++) {
      const shade = 0.82 + rnd() * 0.36;
      g.fillStyle = `rgba(${Math.round(106 * shade)},${Math.round(99 * shade)},${Math.round(87 * shade)},1)`;
      g.fillRect(x * step + 1, y * step + 1, step - 2, step - 2);
      for (let i = 0; i < 26; i++) {
        const px = x * step + rnd() * step, py = y * step + rnd() * step;
        g.fillStyle = `rgba(${rnd() < 0.5 ? 60 : 150},${rnd() < 0.5 ? 56 : 142},${rnd() < 0.5 ? 48 : 126},${0.05 + rnd() * 0.12})`;
        g.beginPath(); g.arc(px, py, 1 + rnd() * 5, 0, 7); g.fill();
      }
    }
  }
  g.strokeStyle = dark;
  g.lineWidth = 2;
  for (let i = 0; i <= tiles; i++) {
    g.beginPath(); g.moveTo(i * step, 0); g.lineTo(i * step, size); g.stroke();
    g.beginPath(); g.moveTo(0, i * step); g.lineTo(size, i * step); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowTexture(size = 128, inner = 'rgba(255,200,120,1)', outer = 'rgba(255,120,20,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.35, 'rgba(255,170,80,0.55)');
  grd.addColorStop(1, outer);
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildDungeon(scene, renderer) {
  const rnd = mulberry32(77);
  const group = new THREE.Group();
  scene.add(group);

  scene.fog = new THREE.FogExp2(0x101820, 0.032);
  scene.background = new THREE.Color(0x070b10);

  // ---- lighting: cold ambient, warm braziers
  const amb = new THREE.HemisphereLight(0xa8cce8, 0x2a241c, 1.15);
  scene.add(amb);
  const key = new THREE.DirectionalLight(0xc6dcff, 2.3);
  key.position.set(-8, 16, 6);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  const S = 14;
  key.shadow.camera.left = -S; key.shadow.camera.right = S;
  key.shadow.camera.top = S; key.shadow.camera.bottom = -S;
  key.shadow.camera.near = 1; key.shadow.camera.far = 60;
  key.shadow.bias = -0.0007;
  scene.add(key);
  scene.add(key.target);
  const fill = new THREE.DirectionalLight(0x8fb6ff, 0.75);
  fill.position.set(6, 10, 14);
  scene.add(fill);

  // ---- floor
  const floorTex = stoneTexture(256);
  floorTex.repeat.set(4, 4);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 14, 1, 1),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.92, metalness: 0.05, color: 0x9aa5ad })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // ---- walls
  const wallMat = new THREE.MeshStandardMaterial({ map: stoneTexture(256, '#4d4a43'), roughness: 0.95, metalness: 0.05, color: 0x9aa5ad });
  wallMat.map.repeat.set(5, 2);
  const wallGeo = new THREE.BoxGeometry(1, 1, 1);
  const H = 4.2, T = 0.7;
  const walls = [
    [0, H / 2, -7, 14, H, T],
    [0, H / 2, 7, 14, H, T],
    [-7, H / 2, 0, T, H, 14],
    [7, H / 2, 0, T, H, 14],
  ];
  for (const [x, y, z, w, h, d] of walls) {
    const m = new THREE.Mesh(wallGeo, wallMat);
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);
  }

  // ---- pillars
  const pillarMat = new THREE.MeshStandardMaterial({ map: stoneTexture(128, '#3f444b'), color: 0x6a7480, roughness: 0.95, metalness: 0.03 });
  const pillarPos = [[-5.5, -5.5], [5.5, -5.5]];
  for (const [x, z] of pillarPos) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.68, 4.6, 8), pillarMat);
    p.position.set(x, 2.3, z);
    p.castShadow = true; p.receiveShadow = true;
    group.add(p);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.4, 1.7), pillarMat);
    cap.position.set(x, 4.75, z);
    cap.castShadow = true;
    group.add(cap);
  }

  // ---- braziers with flickering light
  const braziers = [];
  const glowTex = glowTexture();
  const bowlMat = new THREE.MeshStandardMaterial({ color: 0x6b5a44, roughness: 0.55, metalness: 0.45 });
  for (const [x, z] of [[-2.3, -1.0], [2.3, -1.0], [-2.3, 2.0], [2.3, 2.0]]) {
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.3, 0.42, 12), bowlMat);
    bowl.position.set(x, 1.15, z);
    bowl.castShadow = true;
    group.add(bowl);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.16, 1.0, 8), bowlMat);
    stem.position.set(x, 0.5, z);
    stem.castShadow = true;
    group.add(stem);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff8a1e, transparent: true, opacity: 0.95 })
    );
    flame.position.set(x, 1.62, z);
    flame.scale.y = 1.6;
    group.add(flame);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.85,
    }));
    glow.position.set(x, 1.7, z);
    glow.scale.setScalar(2.6);
    group.add(glow);
    const light = new THREE.PointLight(0xffa24a, 26, 24, 2);
    light.position.set(x, 2.2, z);
    group.add(light);
    braziers.push({ flame, light, phase: rnd() * 6.28 });
  }

  // ---- wall torches
  const torchLights = [];
  for (const [x, z, ry] of [[-4, -6.55, 0], [4, -6.55, 0], [-6.55, -2.5, Math.PI / 2], [6.55, -2.5, -Math.PI / 2]]) {
    const bracket = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.7, 6), bowlMat);
    bracket.rotation.x = Math.PI / 2;
    bracket.position.set(x, 2.7, z);
    group.add(bracket);
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd08a }));
    fl.position.set(x, 2.95, z);
    fl.scale.y = 1.7;
    group.add(fl);
    const gl = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 }));
    gl.position.set(x, 3.0, z);
    gl.scale.setScalar(2.6);
    group.add(gl);
    const pl = new THREE.PointLight(0xffa855, 14, 14, 2);
    pl.position.set(x, 3.1, z);
    group.add(pl);
    torchLights.push({ fl, gl, pl, phase: rnd() * 6.28 });
  }

  // ---- banners on the back wall
  const bannerMat = new THREE.MeshStandardMaterial({ color: 0x7a1f24, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  const bannerTrim = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.5, metalness: 0.6 });
  for (const x of [-2.2, 2.2]) {
    const b = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 2.7, 1, 4), bannerMat);
    b.position.set(x, 2.6, -6.55);
    group.add(b);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 6), bannerTrim);
    rod.rotation.z = Math.PI / 2;
    rod.position.set(x, 3.98, -6.55);
    group.add(rod);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), bannerTrim);
    gem.position.set(x, 2.6, -6.49);
    group.add(gem);
  }

  // ---- floor stain under the fight area
  const stain = new THREE.Mesh(
    new THREE.CircleGeometry(3.6, 32),
    new THREE.MeshBasicMaterial({ map: glowTexture(128, 'rgba(10,8,6,0.55)', 'rgba(10,8,6,0)'), transparent: true, depthWrite: false })
  );
  stain.rotation.x = -Math.PI / 2;
  stain.position.set(0, 0.012, 0);
  group.add(stain);

  // ---- rubble and bones so the floor is not empty
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x5c5f63, roughness: 1, flatShading: true });
  for (let i = 0; i < 20; i++) {
    const s = 0.09 + rnd() * 0.2;
    const r = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 0), rubbleMat);
    const a = rnd() * Math.PI * 2, d = 2.6 + rnd() * 4.6;
    r.position.set(Math.cos(a) * d, s * 0.4, Math.sin(a) * d);
    r.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
    r.castShadow = true;
    group.add(r);
  }

  // ---- dust motes
  const N = 260;
  const pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = (rnd() - 0.5) * 16;
    pos[i * 3 + 1] = 0.3 + rnd() * 5;
    pos[i * 3 + 2] = (rnd() - 0.5) * 16;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dustTex = glowTexture(64, 'rgba(230,240,255,0.9)', 'rgba(200,220,255,0)');
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
    color: 0xcfe6ff, size: 0.09, map: dustTex, transparent: true, opacity: 0.5, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  group.add(dust);

  return {
    key,
    update(dt, t) {
      for (const b of braziers) {
        const f = 0.82 + 0.18 * Math.sin(t * 9 + b.phase) + 0.08 * Math.sin(t * 21 + b.phase * 2);
        b.light.intensity = 26 * f;
        b.flame.scale.set(1 + 0.08 * Math.sin(t * 13 + b.phase), 1.5 * f, 1 + 0.08 * Math.cos(t * 11 + b.phase));
      }
      for (const t2 of torchLights) {
        const f = 0.8 + 0.2 * Math.sin(t * 11 + t2.phase) + 0.1 * Math.sin(t * 27 + t2.phase * 3);
        t2.pl.intensity = 13 * f;
        t2.gl.material.opacity = 0.75 + 0.2 * f;
        t2.fl.scale.set(1, 1.7 * f, 1);
      }
      const arr = dustGeo.attributes.position.array;
      for (let i = 0; i < N; i++) arr[i * 3 + 1] += Math.sin(t * 0.6 + i) * 0.0008;
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}
