/* arbaa patch — camera orbit + working auto-attack. Added 23 Dec 2026.
   Plain script, loaded after the game bundle. Uses the game's own exposed hooks:
   __hero, __enemies, __sys, __camera, __ui, __camMode. No framework, no build step. */
(function () {
  'use strict';
  var W = window;
  var log = [];
  function note(m) { log.push(m); if (log.length > 40) log.shift(); }
  W.__patchLog = log;

  // ---------------------------------------------------------------- camera
  var cam = W.__camera;
  if (!cam) { note('no camera'); return; }

  var C = {
    yaw: (W.__camYaw3 ? W.__camYaw3() : 0),
    pitch: 0.46,          // radians above the hero, 26 deg
    dist: 8.6,            // wanted distance behind
    fit: 8.6,             // distance actually used after wall pull-in
    combat: 0,            // 0 = travel framing, 1 = pulled in for a fight
    minDist: 3.4, maxDist: 14,
    minPitch: 0.10, maxPitch: 0.95,
    lookY: 1.6,           // aim above the hero so he sits low in frame
    pos: null, look: null,
    lastT: 0, wasCine: false
  };
  W.__cam = C;
  W.__ringFreeze = function () {
    var els = document.querySelectorAll('.patch-ring');
    for (var i = 0; i < els.length; i++) { els[i].style.opacity = '1'; }
    return els.length;
  };

  var V3 = null; // resolved lazily from the hero's position vector
  function vec() {
    if (!V3) V3 = W.__hero.root.position.constructor;
    return new V3();
  }
  function damp(cur, to, lambda, dt) { return cur + (to - cur) * (1 - Math.exp(-lambda * dt)); }

  // The dungeon's own walkable box is the cheapest honest wall oracle: the game
  // already clamps the hero to it, so a camera point that survives the same
  // clamp unchanged is inside the room. Shorten the boom until it does.
  var probeV = null;
  function insideRoom(x, z) {
    var sys = W.__sys; if (!sys || !sys.clampHero) return true;
    if (!probeV) probeV = vec();
    probeV.set(x, 0, z);
    sys.clampHero(probeV);
    return Math.abs(probeV.x - x) < 0.02 && Math.abs(probeV.z - z) < 0.02;
  }
  function fitDist(px, pz, d0) {
    var d = d0 || C.dist;
    for (var i = 0; i < 10; i++) {
      var hx = Math.cos(C.pitch) * d;
      if (insideRoom(px + Math.sin(C.yaw) * hx, pz + Math.cos(C.yaw) * hx)) break;
      d *= 0.86;
      if (d < C.minDist) { d = C.minDist; break; }
    }
    return d;
  }

  function pose(dt) {
    var h = W.__hero; if (!h || !h.root) return;
    var p = h.root.position;
    // Combat pull-in. Aura Kingdom's camera closes in on the character for a fight (character is
    // 21.3% of frame height in combat against 11.1% travelling, and his feet sit lower in frame,
    // measured off the Steam release). Ours never moved at all. Ease in when a live enemy is on
    // top of the hero, ease back out when the room is clear.
    var en = W.__enemies || [], close = 0;
    for (var ei = 0; ei < en.length; ei++) {
      var ee = en[ei];
      if (!ee || !ee.root || ee.dead > 0 || !(ee.hp > 0)) continue;
      var ddx = ee.root.position.x - p.x, ddz = ee.root.position.z - p.z;
      if (ddx * ddx + ddz * ddz < 4.5 * 4.5) { close = 1; break; }
    }
    C.combat = damp(C.combat || 0, close, 3.2, dt);
    var want = fitDist(p.x, p.z, C.dist * (1 - 0.18 * C.combat));
    C.fit = C.fit ? damp(C.fit, want, want < C.fit ? 26 : 7, dt) : want;
    if (C.fit < C.minDist) C.fit = C.minDist;
    var hx = Math.cos(C.pitch) * C.fit, hy = Math.sin(C.pitch) * C.fit;
    var tx = p.x + Math.sin(C.yaw) * hx,
        ty = C.lookY + hy,
        tz = p.z + Math.cos(C.yaw) * hx;
    var lx = p.x, ly = C.lookY, lz = p.z;
    if (!C.pos || C.wasCine) {
      C.pos = vec().set(tx, ty, tz);
      C.look = vec().set(lx, ly, lz);
      C.wasCine = false;
    } else {
      var kp = 1 - Math.exp(-11 * dt), kl = 1 - Math.exp(-16 * dt);
      C.pos.x = damp(C.pos.x, tx, 11, dt); C.pos.y = damp(C.pos.y, ty, 11, dt); C.pos.z = damp(C.pos.z, tz, 11, dt);
      C.look.x = damp(C.look.x, lx, 16, dt); C.look.y = damp(C.look.y, ly, 16, dt); C.look.z = damp(C.look.z, lz, 16, dt);
    }
    cam.position.copy(C.pos);
    cam.lookAt(C.look);
    if (W.__camDist !== C.fit) W.__camDist = C.fit;
  }

  // Take the pose over at the last possible moment: the renderer calls this
  // right before drawing, after the game loop has already set its own pose.
  var origUMW = cam.updateMatrixWorld;
  cam.updateMatrixWorld = function (force) {
    var now = performance.now();
    var dt = C.lastT ? Math.min(0.1, Math.max(0.001, (now - C.lastT) / 1000)) : 0.016;
    C.lastT = now;
    var cine = W.__camMode === 'cine';
    if (cine) { C.wasCine = true; C.pos = null; C.fit = 0; }
    else { try { pose(dt); } catch (e) { note('pose ' + e.message); } }
    return origUMW.call(this, force);
  };

  // ------------------------------------------------------------- gestures
  var drag = null, pinch = null;
  function isControl(el) {
    while (el && el !== document.body) {
      if (el.matches && el.matches('.joy,.atk,.mute,button,.sys-panel,.sys-btn,#auto-atk,.pt-joy,.pt-atk')) return true;
      el = el.parentElement;
    }
    return false;
  }
  function onDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isControl(e.target)) return;
    if (pinch) return;
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  }
  function onMove(e) {
    if (pinch || !drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    C.yaw -= dx * 0.0055;
    C.pitch = Math.max(C.minPitch, Math.min(C.maxPitch, C.pitch + dy * 0.0042));
  }
  function onUp(e) { if (drag && e.pointerId === drag.id) drag = null; }
  W.addEventListener('pointerdown', onDown, true);
  W.addEventListener('pointermove', onMove, true);
  W.addEventListener('pointerup', onUp, true);
  W.addEventListener('pointercancel', onUp, true);

  function touchDist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
  W.addEventListener('touchstart', function (e) {
    if (e.touches.length === 2) { pinch = { d: touchDist(e.touches), dist: C.dist }; drag = null; }
  }, { passive: true, capture: true });
  W.addEventListener('touchmove', function (e) {
    if (e.touches.length === 2 && pinch) {
      var d = touchDist(e.touches);
      if (d > 10) C.dist = Math.max(C.minDist, Math.min(C.maxDist, pinch.dist * (pinch.d / d)));
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false, capture: true });
  W.addEventListener('touchend', function (e) {
    if (e.touches.length < 2) pinch = null;
  }, { passive: true, capture: true });
  W.addEventListener('wheel', function (e) {
    C.dist = Math.max(C.minDist, Math.min(C.maxDist, C.dist * (1 + e.deltaY * 0.0012)));
  }, { passive: true });

  // ---------------------------------------------------------- auto-attack
  var AUTO = { on: true, target: null, stuckT: 0, lastPos: null, manualT: 0 };

  function builtinBtn() { return document.getElementById('auto-atk'); }
  function syncBuiltin() {
    var b = builtinBtn(); if (!b) return;
    if ((W.__autoAttack === true) !== AUTO.on) b.click();
  }
  function setAuto(v) {
    AUTO.on = !!v;
    syncBuiltin();
    paintBtn();
  }

  var btn = null, btnDot = null, marker = null;
  function paintBtn() {
    if (!btn) return;
    btn.classList.toggle('on', AUTO.on);
    btn.setAttribute('aria-pressed', AUTO.on ? 'true' : 'false');
    btn.querySelector('.lbl').textContent = AUTO.on ? 'تلقائي' : 'يدوي';
    btn.querySelector('.dot').style.background = AUTO.on ? '#7dff9a' : 'rgba(255,255,255,.35)';
  }

  function ui() { return W.__ui; }
  function stopDrive() {
    var u = ui(); if (!u) return;
    u.state.x = 0; u.state.y = 0; u.state.mag = 0;
  }

  function pickTarget() {
    var h = W.__hero, sys = W.__sys, en = W.__enemies;
    if (!h || !sys || !en) return null;
    var room = sys.probe ? sys.probe().room : 0;
    var best = null, bd = 1e9;
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (!e || e.dead > 0 || e.hp <= 0) continue;
      if (e.room !== undefined && e.room !== room) continue;
      var d = Math.hypot(e.root.position.x - h.root.position.x, e.root.position.z - h.root.position.z);
      if (d < bd) { bd = d; best = e; }
    }
    AUTO.dist = bd;
    return best;
  }

  // ------------------------------------------------------- target panel
  // Aura Kingdom announces the selected enemy twice: a floating plate over the
  // creature and a fixed bar at the top of the screen. The game's own floating
  // bar is wired to the first enemy in the array rather than to the one you are
  // fighting, so it is hidden and this panel carries the read.
  var TGT = { id: null, hp: {}, until: 0 };
  var tpanel = null, tName = null, tChip = null, tFill = null, tPct = null,
      tRageWrap = null, tRageFill = null, tRageTxt = null;

  var KIND_NAME = {
    boss: 'غول الكهف',
    shield: 'حامل الدرع',
    charge: 'الهادم',
    archer: 'الرامي',
    wraith: 'الطيف',
    splitter: 'الشقيقة',
    small: 'الشقيقة',
    heavy: 'الضخم'
  };

  function enemyKind(e) {
    var k = (e && e.cfg && e.cfg.kind) || '';
    return KIND_NAME[k] || 'غول الكهف';
  }
  function enemyId(e) {
    return e && e.root ? e.root.uuid : null;
  }

  // the target is whatever the hero just hurt; otherwise the nearest living enemy
  function updateTarget() {
    var en = W.__enemies || [], h = W.__hero, now = performance.now();
    if (!h) return null;
    var seen = {}, best = null, bd = 1e9;
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (!e || !e.root) continue;
      var id = enemyId(e);
      seen[id] = 1;
      var prev = TGT.hp[id];
      if (prev !== undefined && e.hp < prev - 0.5 && e.dead <= 0) {
        TGT.id = id; TGT.until = now + 6000;
      }
      TGT.hp[id] = e.hp;
      if (e.dead <= 0 && e.hp > 0) {
        var d = Math.hypot(e.root.position.x - h.root.position.x, e.root.position.z - h.root.position.z);
        if (d < bd) { bd = d; best = e; }
      }
    }
    var cur = null;
    for (var j = 0; j < en.length; j++) if (enemyId(en[j]) === TGT.id) cur = en[j];
    if (!cur || cur.dead > 0 || cur.hp <= 0 || now > TGT.until) cur = null;
    if (!cur && AUTO.on && AUTO.target && AUTO.target.dead <= 0 && AUTO.target.hp > 0) {
      cur = AUTO.target; TGT.id = enemyId(cur); TGT.until = now + 1200;
    }
    if (!cur) { TGT.id = null; return null; }
    return cur;
  }

  function paintTarget() {
    if (!tpanel) return;
    var e = updateTarget();
    if (!e) { tpanel.style.opacity = '0'; return; }
    var boss = !!(e.cfg && e.cfg.boss);
    tpanel.style.opacity = '1';
    tpanel.classList.toggle('boss', boss);
    tName.textContent = enemyKind(e);
    tChip.textContent = boss ? 'زعيم' : 'عادي';
    var pct = Math.max(0, Math.min(1, e.hp / (e.maxHp || 1)));
    tFill.style.width = (pct * 100).toFixed(1) + '%';
    tPct.textContent = Math.round(pct * 100) + '%';
    if (boss) {
      // second bar: how close the boss is to enraging at half health
      tRageWrap.style.display = 'block';
      var rage = Math.max(0, Math.min(1, (1 - pct) / 0.5));
      tRageFill.style.width = (rage * 100).toFixed(1) + '%';
      tRageTxt.textContent = pct <= 0.5 ? 'غاضب' : 'الغضب';
      tRageWrap.classList.toggle('hot', pct <= 0.5);
    } else {
      tRageWrap.style.display = 'none';
    }
  }

  // my chrome belongs to gameplay only: hide it while the story gate or the
  // intro film owns the screen
  function syncChrome() {
    var gate = !!document.querySelector('.cine-root.gate');
    var cine = W.__camMode === 'cine';
    var hide = gate || cine;
    if (btn) btn.style.display = hide ? 'none' : 'flex';
    if (hide && tpanel) tpanel.style.opacity = '0';
    if (hide && marker) marker.style.opacity = '0';
    return hide;
  }

  function tick() {
    var h = W.__hero, u = ui(), sys = W.__sys;
    if (!h || !u || !sys) return;
    syncBuiltin();
    if (syncChrome()) { stopDrive(); return; }
    helmOff();
    eyesOn();
    eyeTick();
    mergeTick();
    nameNodes();
    paletteTick();
    stampTick();
    stunRelease();
    doorHint();
    castTick();
    detectHits();
    paintTarget();
    if (!AUTO.on || sys.paused || (sys.probe && sys.probe().open)) { stopDrive(); hideMarker(); return; }
    if (performance.now() - AUTO.manualT < 700) { hideMarker(); return; }   // the player is steering
    var t = pickTarget();
    AUTO.target = t;
    if (!t) { stopDrive(); hideMarker(); return; }
    var tp = t.root.position, hp = h.root.position;
    var dx = tp.x - hp.x, dz = tp.z - hp.z, d = Math.hypot(dx, dz) || 1;
    showMarker(t);
    if (d > 2.9) {
      var r = C.yaw;
      var nx = dx / d, nz = dz / d;
      var fwd = -nx * Math.sin(r) - nz * Math.cos(r);
      var rgt = nx * Math.cos(r) - nz * Math.sin(r);
      u.state.x = rgt; u.state.y = fwd; u.state.mag = 1;
      // stuck check: pushed a wall for a while with no progress
      if (AUTO.lastPos && Math.hypot(hp.x - AUTO.lastPos.x, hp.z - AUTO.lastPos.z) < 0.06) {
        AUTO.stuckT += 60;
      } else AUTO.stuckT = 0;
      AUTO.lastPos = { x: hp.x, z: hp.z };
      if (AUTO.stuckT > 1800) { stopDrive(); }
    } else {
      stopDrive();
      AUTO.lastPos = null; AUTO.stuckT = 0;
      if (h.attacking <= 0) u.state.attack = true;
    }
  }


  // ------------------------------------------------------- ember eyes
  // The knight's own eye slits (Knight_Eye_Helm_GlowL/R) sit behind the gold brow
  // plate, so the visor reads as a black band with no face. Copy the treatment the
  // boss already uses: two emissive slits standing proud of the band.
  //
  // They ride the Head bone (which is sane in this rig: world 1.24 m up, right where
  // the head is). Do NOT try to place them from the eye meshes' skinned vertices or
  // from SkinnedMesh.getVertexPosition: on this model those come back 20-25 cm off
  // the head, and a quad placed that way lands in empty space beside the helmet.
  // The offsets below are measured off the visor band in the game frame.
  // window.__THREE__ is only a version string in this build, so the classes come
  // off live scene objects, the way art.js does it.
  var EYEK = null;
  function eyeKits() {
    if (EYEK) return EYEK;
    var h = W.__hero; if (!h || !h.root) return null;
    var scene = h.root; while (scene.parent) scene = scene.parent;
    var any = null, plain = null;
    scene.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      if (!any) any = o;
      if (!plain && !o.isSkinnedMesh && o.material && !Array.isArray(o.material)) plain = o;
    });
    var src = plain || any;
    if (!src) return null;
    var MeshC = src.constructor;
    if (MeshC.prototype && MeshC.prototype.isSkinnedMesh) MeshC = Object.getPrototypeOf(MeshC.prototype).constructor;
    EYEK = { Mesh: MeshC, Mat: src.material.constructor, Geo: src.geometry.constructor, F32: src.geometry.attributes.position.constructor };
    return EYEK;
  }
  var EYES = null, HEADBONE = null;
  var EYE_UP = 0.134, EYE_FWD = 0.172, EYE_SIDE = 0.058, EYE_W = 0.086, EYE_H = 0.044;
  function eyesOn() {
    if (EYES) return;
    var K = eyeKits(); if (!K) return;
    var h = W.__hero; if (!h || !h.root) return;
    var has = false;
    h.root.traverse(function (o) {
      if (o.isBone && o.name === 'Head') HEADBONE = o;
      if (o.isMesh && /^Knight_Eye_Helm_Glow/.test(o.name || '')) has = true;
    });
    if (!has || !HEADBONE) return;
    var geo = new K.Geo();
    geo.setAttribute('position', new K.F32(new Float32Array([-0.5, 0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0, -0.5, -0.5, 0]), 3));
    geo.setAttribute('normal', new K.F32(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    var mat = new K.Mat({
      color: 0x000000, emissive: 0xff5410, emissiveIntensity: 2.0,
      toneMapped: false, transparent: true, opacity: 0.98,
      blending: 2, depthWrite: false, side: 2
    });
    var Q = h.root.quaternion.constructor;
    // calibrate the face axis in the bone's own frame, once: the model faces -Z in
    // the hero's frame, so that direction expressed in head-bone space rides the
    // head's own rotation instead of the body's
    HEADBONE.updateWorldMatrix(true, false);
    var qb = HEADBONE.getWorldQuaternion(new Q());
    var qr = h.root.getWorldQuaternion(new Q());
    var faceW = vec().set(0, 0, -1).applyQuaternion(qr).normalize();
    var faceLocal = faceW.clone().applyQuaternion(qb.clone().invert()).normalize();
    var rightLocal = vec().set(1, 0, 0).applyQuaternion(qr).normalize().applyQuaternion(qb.clone().invert()).normalize();
    EYES = { q: Q, quads: [], faceLocal: faceLocal, rightLocal: rightLocal };
    W.__eyes = EYES;
    for (var i = 0; i < 2; i++) {
      var quad = new K.Mesh(geo, mat);
      quad.name = 'patchEye' + i;
      quad.scale.set(0.062, 0.026, 1);
      quad.renderOrder = 6;
      quad.frustumCulled = false;
      HEADBONE.add(quad);
      EYES.quads.push(quad);
    }
    eyeTick();
  }
  function eyeTick() {
    if (!EYES || !HEADBONE) return;
    var h = W.__hero; if (!h || !h.root) return;
    HEADBONE.updateWorldMatrix(true, false);
    var hp = HEADBONE.getWorldPosition(vec());
    var qb = HEADBONE.getWorldQuaternion(new EYES.q());
    var fwd = vec().copy(EYES.faceLocal).applyQuaternion(qb).normalize();
    var rgt = vec().copy(EYES.rightLocal).applyQuaternion(qb).normalize();
    for (var i = 0; i < EYES.quads.length; i++) {
      var quad = EYES.quads[i];
      var side = (i === 0 ? -1 : 1) * EYE_SIDE;
      var wp = vec().copy(hp).addScaledVector(fwd, EYE_FWD).addScaledVector(rgt, side);
      wp.y += EYE_UP;
      quad.position.copy(HEADBONE.worldToLocal(wp.clone()));
      var upv = vec().copy(rgt).cross(fwd).normalize();
      quad.lookAt(hp.clone().addScaledVector(fwd, 1).addScaledVector(upv, 0.34));
      // the bone carries a 0.603 world scale: a child quad shrinks with it, so undo
      // that here or the slits come out 40 % small and disappear into the band
      var ws = HEADBONE.getWorldScale(vec());
      quad.scale.set(EYE_W / (ws.x || 1), EYE_H / (ws.y || 1), 1);
    }
  }


  // --------------------------------------------------- draw-call merge
  // Every character model arrives as ~105 separate meshes (one per armour plate),
  // which costs a draw call each: 1,400+ a frame on a phone. Nothing here needs
  // that granularity - the plates share a skeleton and a handful of materials - so
  // each character's meshes are welded into one geometry per material. The
  // originals stay in the graph, invisible, so anything that looks one up by name
  // still finds it.
  var MERGE_LOG = [];
  function mergeChar(root) {
    if (!root) return null;
    var groups = {}, before = 0, names = {};
    root.traverse(function (o) {
      if (!o.isMesh) return;
      before++;
      if (!o.isSkinnedMesh || !o.skeleton || Array.isArray(o.material)) return;
      if (!o.visible) return;                     // never weld a hidden part into view
      var g = o.geometry;
      if (!g || !g.attributes || !g.attributes.position) return;
      if (g.morphAttributes && Object.keys(g.morphAttributes).length) return;
      // group by what the material LOOKS like, not by its identity: the model ships
      // one material instance per armour plate, so uuid grouping merges nothing
      var mt = o.material;
      var msig = [mt.type, mt.color ? mt.color.getHexString() : '-',
        mt.map ? mt.map.uuid : '-', mt.normalMap ? mt.normalMap.uuid : '-',
        mt.roughnessMap ? mt.roughnessMap.uuid : '-', mt.metalnessMap ? mt.metalnessMap.uuid : '-',
        'r' + mt.roughness, 'm' + mt.metalness,
        mt.emissive ? mt.emissive.getHexString() : '-', 'ei' + mt.emissiveIntensity,
        mt.transparent ? 't' + mt.opacity : 'opaque', 'vc' + mt.vertexColors,
        's' + mt.side, 'f' + mt.flatShading, 'a' + mt.alphaTest].join('|');
      var sig = Object.keys(g.attributes).sort().join(',') + '|' + (g.index ? 1 : 0);
      // the loader gives every primitive its own Skeleton object, but they all point
      // at the same bones, so the bones are the identity that matters
      var bones = o.skeleton.bones;
      var bkey = bones.length + '|' + (bones[0] ? bones[0].uuid : '-') + '|' + (bones[bones.length - 1] ? bones[bones.length - 1].uuid : '-');
      var key = bkey + '|' + msig + '|' + sig;
      (groups[key] = groups[key] || []).push(o);
    });
    var made = 0;
    for (var k in groups) {
      var list = groups[k];
      if (list.length < 2) continue;
      var first = list[0], g0 = first.geometry, anames = Object.keys(g0.attributes);
      var vTotal = 0, iTotal = 0, i, j;
      for (i = 0; i < list.length; i++) {
        var gi = list[i].geometry;
        vTotal += gi.attributes.position.count;
        iTotal += gi.index ? gi.index.count : gi.attributes.position.count;
      }
      var geo = new g0.constructor();
      for (var n = 0; n < anames.length; n++) {
        var name = anames[n], src0 = g0.attributes[name];
        var arr = new src0.array.constructor(vTotal * src0.itemSize), off = 0;
        for (i = 0; i < list.length; i++) {
          var a = list[i].geometry.attributes[name];
          if (!a || a.itemSize !== src0.itemSize) { arr = null; break; }
          arr.set(a.array, off); off += a.count * a.itemSize;
        }
        if (!arr) { geo = null; break; }
        geo.setAttribute(name, new src0.constructor(arr, src0.itemSize, src0.normalized));
      }
      if (!geo) continue;
      var idxArr = vTotal > 65535 ? new Uint32Array(iTotal) : new Uint16Array(iTotal);
      var io = 0, vOff = 0;
      for (i = 0; i < list.length; i++) {
        var gg = list[i].geometry, cnt = gg.attributes.position.count;
        if (gg.index) { var ia = gg.index.array; for (j = 0; j < ia.length; j++) idxArr[io++] = ia[j] + vOff; }
        else { for (j = 0; j < cnt; j++) idxArr[io++] = j + vOff; }
        vOff += cnt;
      }
      // pass a plain array: three.js then picks Uint16/Uint32 from the vertex count.
      // Wrapping a Uint32 index array in a Uint16 attribute silently truncates every
      // index above 65535 and shreds the mesh.
      geo.setIndex(Array.prototype.slice.call(idxArr));
      geo.computeBoundingSphere();
      var mesh = new first.constructor(geo, first.material);
      mesh.name = 'merged_' + (first.name || made);
      mesh.bindMode = first.bindMode;
      mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
      mesh.frustumCulled = false;
      mesh.bind(first.skeleton, first.bindMatrix);
      first.parent.add(mesh);
      for (i = 0; i < list.length; i++) list[i].visible = false;
      made++;
    }
    var after = 0;
    root.traverse(function (o) { if (o.isMesh && o.visible) after++; });
    return { before: before, after: after, made: made };
  }
  function mergeTick() {
    if (!W.__hero || !W.__hero.root) return;
    var targets = [W.__hero.root];
    var en = W.__enemies || [];
    for (var i = 0; i < en.length; i++) if (en[i] && en[i].root) targets.push(en[i].root);
    for (var t = 0; t < targets.length; t++) {
      var r = targets[t];
      if (!r || r.userData.__merged) continue;
      r.userData.__merged = true;
      var res = mergeChar(r);
      if (res) MERGE_LOG.push(res);
    }
    if (MERGE_LOG.length) { W.__mergeLog = MERGE_LOG.slice(); }
  }

  var NAMED = false;
  function nameNodes() {
    if (NAMED) return;
    var sc = W.__scene, h = W.__hero, en = W.__enemies || [];
    if (!sc || !h || !h.root) return;
    var heroSet = [h.root], enemySet = [];
    for (var i = 0; i < en.length; i++) if (en[i] && en[i].root) enemySet.push(en[i].root);
    function holds(node, list) {
      var found = false;
      node.traverse(function (o) { if (!found && list.indexOf(o) !== -1) found = true; });
      return found;
    }
    function countMeshes(node) { var n = 0; node.traverse(function (o) { if (o.isMesh) n++; }); return n; }
    var lights = 0;
    for (var c = 0; c < sc.children.length; c++) {
      var node = sc.children[c];
      if (node.name) continue;
      if (holds(node, heroSet)) node.name = 'hero';
      else if (holds(node, enemySet)) node.name = 'enemies';
      else if (node.isLight) { node.name = 'light-' + (++lights); }
      else {
        var hasLight = false;
        node.traverse(function (o) { if (o.isLight) hasLight = true; });
        if (hasLight) node.name = 'lights';
        else if (countMeshes(node) > 100) node.name = 'room-geometry';
        else if (countMeshes(node) > 0) node.name = 'props';
        else node.name = 'ui-3d';
      }
    }
    NAMED = true;
  }


  // ------------------------------------------------------- room palette
  // Values measured by the art agent on the live build (ROOM_PALETTE.md). The bundle
  // builds rooms two and three on demand, so this is applied from the room index every
  // frame rather than once: a one-shot apply would miss every room after the first.
  // Lever order is the spec's: braziers, then key and fill, then fog, then stone last.
  var PAL = {
    0: { fog: 0x0c1a2a, dens: 0.032, bg: 0x060c14, hsky: 0x9fc0dd, hground: 0x1e232a, hint: 1.00,
         key: 0xc0daf8, keyI: 2.15, fill: 0x7fa8d8, fillI: 0.60,
         stone: 0x51688c, rough: 0.94, braz: 0xffa855, brazI: 24 },
    1: { fog: 0x0a1410, dens: 0.042, bg: 0x050a07, hsky: 0x9fc9b4, hground: 0x1a221c, hint: 0.85,
         key: 0xa8d8bc, keyI: 2.10, fill: 0x4f9f78, fillI: 0.65,
         stone: 0x44604a, rough: 0.96, braz: 0xffb46a, brazI: 6 },
    2: { fog: 0x16090a, dens: 0.045, bg: 0x0a0505, hsky: 0xd8a486, hground: 0x241412, hint: 0.85,
         key: 0xffc38f, keyI: 2.40, fill: 0xff7a3c, fillI: 0.70,
         stone: 0xb0664a, rough: 0.90, braz: 0xff6a2a, brazI: 34 }
  };
  var STONE_BASE = [0x9aa5ad, 0x6a7480];
  var BRAZ_BASE = { 0xffa24a: 26, 0xffa855: 13 };
  var PAL_ROOM = -1, stoneMats = [], brazLights = [], hemiL = null, keyL = null, fillL = null;
  function paletteScan() {
    var sc = W.__scene; if (!sc) return;
    stoneMats = []; brazLights = []; hemiL = null; keyL = null; fillL = null;
    sc.traverse(function (o) {
      if (o.isHemisphereLight) { if (!hemiL) hemiL = o; return; }
      if (o.isDirectionalLight) { if (!keyL) keyL = o; else if (!fillL) fillL = o; return; }
      if (o.isPointLight) {
        var h = o.color.getHex();
        if (!o.userData.__braz && BRAZ_BASE[h] !== undefined) { o.userData.__braz = true; o.userData.__base = BRAZ_BASE[h]; }
        if (o.userData.__braz) brazLights.push(o);
        return;
      }
      if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.color) {
        var m = o.material;
        if (!m.userData.__stone && STONE_BASE.indexOf(m.color.getHex()) >= 0) m.userData.__stone = true;
        if (m.userData.__stone && stoneMats.indexOf(m) < 0) stoneMats.push(m);
      }
    });
  }
  function paletteTick() {
    var sc = W.__scene, sys = W.__sys;
    if (!sc || !sys) return;
    var room = Math.max(0, Math.min(2, sys.room | 0));
    if (room !== PAL_ROOM) { paletteScan(); PAL_ROOM = room; }
    var p = PAL[room] || PAL[0], i;
    // braziers keep their flicker: their own update writes base * f each frame, so read
    // that ratio back and rescale it instead of flattening the light to a constant
    for (i = 0; i < brazLights.length; i++) {
      var L = brazLights[i], base = L.userData.__base || 26;
      var f = Math.max(0.4, Math.min(1.4, L.intensity / base));
      L.color.setHex(p.braz);
      L.intensity = p.brazI * f;
    }
    if (hemiL) { hemiL.color.setHex(p.hsky); hemiL.groundColor.setHex(p.hground); hemiL.intensity = p.hint; }
    if (keyL) { keyL.color.setHex(p.key); keyL.intensity = p.keyI; }
    if (fillL) { fillL.color.setHex(p.fill); fillL.intensity = p.fillI; }
    if (sc.fog) { sc.fog.color.setHex(p.fog); if (sc.fog.density !== undefined) sc.fog.density = p.dens; }
    if (sc.background && sc.background.isColor) sc.background.setHex(p.bg);
    for (i = 0; i < stoneMats.length; i++) { stoneMats[i].color.setHex(p.stone); stoneMats[i].roughness = p.rough; }
    // The key light's shadow map stopped at +-14 units. Floor past that edge gets no
    // shadow test at all, so it renders fully lit and shows up as a bright wedge with a
    // straight edge. +-26 was still short of the room, so the edge still landed on the
    // floor. Fit the frustum to the room itself, at 2048 so the fit stays as sharp as
    // the old 1024/+-14, and refit whenever the room changes.
    if (keyL && keyL.shadow && keyL.shadow.camera) {
      var sig = roomSig();
      if (sig !== keyL.userData.__fitSig) { keyL.userData.__fitSig = sig; fitKeyShadow(keyL); }
    }
  }

  function roomSig() {
    var sc = W.__scene, sys = W.__sys, n = 0;
    if (!sc) return '0';
    for (var c = 0; c < sc.children.length; c++) {
      var nd = sc.children[c];
      if (nd.name === 'hero' || nd.name === 'enemies' || nd.name === 'ui-3d') continue;
      nd.traverse(function (o) { if (o.isMesh) n++; });
    }
    return (((sys && sys.room) | 0) + ':' + n);
  }

  // Fit the key light's shadow frustum to the room's real bounds. Everything that is
  // not the hero, the enemies or 3D UI counts as room (walls, floor, props).
  function fitKeyShadow(keyL) {
    var sc = W.__scene; if (!sc) return;
    var minx = 1e9, miny = 1e9, minz = 1e9, maxx = -1e9, maxy = -1e9, maxz = -1e9;
    sc.updateMatrixWorld(true);
    for (var c = 0; c < sc.children.length; c++) {
      var nd = sc.children[c];
      if (nd.name === 'hero' || nd.name === 'enemies' || nd.name === 'ui-3d') continue;
      nd.traverse(function (o) {
        if (!o.isMesh || !o.geometry) return;
        var g = o.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        var b = g.boundingBox; if (!b) return;
        var e = o.matrixWorld.elements;
        for (var xi = 0; xi < 2; xi++) for (var yi = 0; yi < 2; yi++) for (var zi = 0; zi < 2; zi++) {
          var x = xi ? b.max.x : b.min.x, y = yi ? b.max.y : b.min.y, z = zi ? b.max.z : b.min.z;
          var wx = e[0] * x + e[4] * y + e[8] * z + e[12];
          var wy = e[1] * x + e[5] * y + e[9] * z + e[13];
          var wz = e[2] * x + e[6] * y + e[10] * z + e[14];
          if (wx < minx) minx = wx; if (wx > maxx) maxx = wx;
          if (wy < miny) miny = wy; if (wy > maxy) maxy = wy;
          if (wz < minz) minz = wz; if (wz > maxz) maxz = wz;
        }
      });
    }
    if (minx > maxx) return;
    var cx = (minx + maxx) / 2, cy = (miny + maxy) / 2, cz = (minz + maxz) / 2;
    var sx = maxx - minx, sy = maxy - miny, sz = maxz - minz;
    var rad = 0.5 * Math.sqrt(sx * sx + sy * sy + sz * sz) + 2;
    var cam = keyL.shadow.camera;
    cam.left = -rad; cam.right = rad; cam.top = rad; cam.bottom = -rad;
    var lp = keyL.position;
    var dist = Math.sqrt(Math.pow(lp.x - cx, 2) + Math.pow(lp.y - cy, 2) + Math.pow(lp.z - cz, 2));
    cam.near = 0.5; cam.far = dist + rad * 2 + 10;
    cam.updateProjectionMatrix();
    if (keyL.target) { keyL.target.position.set(cx, cy, cz); keyL.target.updateMatrixWorld(true); }
    if (keyL.shadow.map) { keyL.shadow.map.dispose(); keyL.shadow.map = null; }
    keyL.shadow.mapSize.set(2048, 2048);
    keyL.shadow.bias = -0.0004;
    keyL.shadow.needsUpdate = true;
    W.__fit = { rad: rad, centre: [cx, cy, cz], size: [sx, sy, sz], far: cam.far };
  }

  // ------------------------------------------------------- old helm off
  // The bundle builds its own gold helm on the head bone ("HeroHelm", five
  // meshes, scaled 1.35) for the original Quaternius body, and repositions it
  // every frame. The shipped knight model brings a finished helm of its own, so
  // the built one lands on top of it as a gold dome with the old crest fin.
  // Hide it whenever the model supplies its own helmet.
  var HELM_OFF = false;
  function helmOff() {
    if (HELM_OFF) return;
    var h = W.__hero; if (!h || !h.root) return;
    var own = false, olds = [];
    h.root.traverse(function (o) {
      if (o.isMesh && /^Knight_Gold_Helm/.test(o.name || '')) own = true;
      if (/^HeroHelm/.test(o.name || '')) olds.push(o);
    });
    if (!olds.length) return;
    if (own) { for (var i = 0; i < olds.length; i++) olds[i].visible = false; HELM_OFF = true; }
  }

  // ------------------------------------------------------- windup read
  // The game telegraphs a heavy enemy swing with a blue ring on the floor. That
  // reads from above but not when the monster is close and fills the screen, so
  // every winding-up enemy also gets a bar over its head: full and amber while
  // there is time, red and nearly empty at the moment it lands.
  var CAST = {};
  // ------------------------------------------------------- build stamp + frame time
  // Nobody could prove which build was played this morning, and every number was
  // ambiguous between wall clock and game clock. Both live on screen from now on.
  // The page clamps dt to 0.05 s (slice.js: Math.min(clock.getDelta(), 0.05)), so a
  // frame time above 50 ms means the simulation is running slower than real time.
  var STAMP = 'v173 staged';
  var FT = { n: 0, t: 0 };
  function stampTick() {
    if (!window.__stamp) {
      var d = document.createElement('div');
      d.id = '__stamp';
      d.style.cssText = 'position:fixed;left:6px;bottom:6px;z-index:9999;font:600 10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;color:#e6d3a3;background:rgba(0,0,0,.5);padding:3px 6px;border-radius:4px;pointer-events:none;white-space:pre;text-align:left';
      document.body.appendChild(d);
      window.__stamp = d;
      FT.t = performance.now();
    }
    FT.n++;
    var now = performance.now();
    if (now - FT.t >= 500) {
      var fps = FT.n * 1000 / (now - FT.t);
      var ms = (now - FT.t) / FT.n;
      window.__stamp.textContent = STAMP + '   ' + fps.toFixed(0) + ' fps   ' + ms.toFixed(1) + ' ms' + (ms > 50 ? '  (slow: sim < real time)' : '');
      FT.n = 0; FT.t = now;
    }
  }

  // ------------------------------------------------------- queued stun release
  // The bundle's onEnemyHit now queues a stun when the hit lands past the enemy's
  // own commit point (attacking <= heavySwing ? 0.26 : 0.2) instead of cancelling
  // the swing. Nothing in the bundle applies the queue, so it is applied here the
  // moment the swing resolves. Without this the guard would silently eat the stun.
  function stunRelease() {
    var en = W.__enemies || [];
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (!e || !(e.pendingStun > 0)) continue;
      if (!(e.attacking > 0)) {
        e.stun = Math.max(e.stun || 0, e.pendingStun);
        e.pendingStun = 0;
      }
    }
  }

  // ------------------------------------------------------- door hint
  // The door stays shut until the room is cleared, and nothing on screen says so. Walk into it
  // with monsters alive and a single line explains why. Said once, then it gets out of the way.
  var DOOR_SAID = false;
  function doorHint() {
    var sys = W.__sys, h = W.__hero;
    if (!sys || !h || !sys.door) return;
    // once said, the line stays while the player is at the door and goes when they walk away
    if (DOOR_SAID) {
      var el = window.__doorHintEl, g0 = sys.door.group || sys.door.mesh;
      if (el && g0 && Math.hypot(h.root.position.x - g0.position.x, h.root.position.z - g0.position.z) > 3.6) {
        el.style.opacity = '0';
        setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 700);
        window.__doorHintEl = null;
      }
      return;
    }
    if (sys.door.open) return;
    var g = sys.door.group || sys.door.mesh; if (!g) return;
    var p = g.position, hp = h.root.position;
    if (Math.hypot(hp.x - p.x, hp.z - p.z) > 2.6) return;
    var alive = 0, en = W.__enemies || [];
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (e && e.root && !(e.dead > 0) && (e.room === undefined || e.room === sys.room)) alive++;
    }
    if (!alive) return;
    DOOR_SAID = true;
    var d = document.createElement('div');
    d.id = '__doorhint';
    d.textContent = '\u0627\u0644\u063a\u0631\u0641\u0629 \u0645\u0642\u0641\u0644\u0629 \u062d\u062a\u0649 \u062a\u0642\u0636\u064a \u0639\u0644\u0649 \u0643\u0644 \u0627\u0644\u0648\u062d\u0648\u0634';
    d.style.cssText = 'position:fixed;left:50%;bottom:26%;transform:translateX(-50%);z-index:9999;font:700 15px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;color:#ffe9b0;background:rgba(8,18,14,.9);border:1px solid rgba(217,180,90,.65);border-radius:12px;padding:10px 16px;text-align:center;max-width:78vw;pointer-events:none;transition:opacity .7s';
    document.body.appendChild(d);
    window.__doorHintEl = d;
  }

  function castTick() {
    var en = W.__enemies || [];
    var live = {};
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (!e || !e.root || !(e.windup > 0) || e.dead > 0) continue;
      var id = enemyId(e);
      live[id] = 1;
      var c = CAST[id];
      if (!c) {
        var el = document.createElement('div');
        el.className = 'patch-cast';
        var fill = document.createElement('i');
        var tip = document.createElement('b');
        tip.textContent = '\u25BC';
        el.appendChild(fill);
        el.appendChild(tip);
        document.body.appendChild(el);
        c = CAST[id] = { el: el, fill: fill };
      }
      var p = e.root.position;
      var v = vec().set(p.x, p.y + 2.05, p.z).project(cam);
      if (v.z > 1) { c.el.style.display = 'none'; continue; }
      var x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
      c.el.style.display = 'block';
      c.el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
      var left = Math.max(0, Math.min(1, e.windup / (e.windupMax || 1)));
      c.fill.style.width = (left * 100).toFixed(1) + '%';
      c.el.classList.toggle('hot', left < 0.34);
    }
    for (var k in CAST) {
      if (!live[k]) { if (CAST[k].el.parentNode) CAST[k].el.remove(); delete CAST[k]; }
    }
  }

  // ---------------------------------------------------------- ground ring
  // Aura Kingdom puts a distinct effect on the ground under the target for every
  // skill. This is the cheap version: a ring at the struck enemy's feet, scaled by
  // the projected size of a metre at that distance, so it reads at any range.
  var rings = [], ringRaf = 0;
  W.__patchStats = W.__patchStats || { hits: 0, rings: 0 };
  function pxPerUnit(p) {
    var a = vec().set(p.x, 0.06, p.z).project(cam);
    var b = vec().set(p.x + 1, 0.06, p.z).project(cam);
    if (a.z > 1 || b.z > 1) return 0;
    return Math.abs((b.x - a.x)) * 0.5 * innerWidth;
  }
  function stepRings(now) {
    for (var i = rings.length - 1; i >= 0; i--) {
      var r = rings[i];
      var t = (now - r.t0) / 760;
      if (t >= 1) { if (r.el.parentNode) r.el.remove(); rings.splice(i, 1); continue; }
      var sc = 0.55 + 0.62 * t;
      var o = t < 0.14 ? t / 0.14 : 1 - (t - 0.14) / 0.86;
      r.el.style.transform = 'translate(-50%,-50%) translate(' + r.x + 'px,' + r.y + 'px) scale(' + sc.toFixed(3) + ')';
      r.el.style.opacity = Math.max(0, Math.min(1, o)).toFixed(3);
    }
    ringRaf = rings.length ? requestAnimationFrame(stepRings) : 0;
  }
  function spawnRing(p, big) {
    if (!cam) return;
    var v = vec().set(p.x, 0.06, p.z).project(cam);
    if (v.z > 1) return;
    var x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    var r = pxPerUnit(p);
    if (r < 6 || r > 260) return;
    var el = document.createElement('div');
    el.className = 'patch-ring';
    var inner = document.createElement('i');
    if (big) inner.className = 'big';
    el.appendChild(inner);
    var d = r * (big ? 3.0 : 2.5);
    el.style.width = el.style.height = d.toFixed(0) + 'px';
    el.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(.55)';
    el.style.opacity = '0.95';
    document.body.appendChild(el);
    rings.push({ el: el, t0: performance.now(), x: x.toFixed(1), y: y.toFixed(1) });
    W.__patchStats.rings++;
    if (rings.length > 14) { var old = rings.shift(); if (old.el.parentNode) old.el.remove(); }
    if (!ringRaf) ringRaf = requestAnimationFrame(stepRings);
  }

  // watch enemy health each tick: a drop is a landed hit
  function detectHits() {
    var en = W.__enemies || [];
    for (var i = 0; i < en.length; i++) {
      var e = en[i];
      if (!e || !e.root) continue;
      var id = enemyId(e), prev = TGT.hp[id];
      if (prev !== undefined && e.hp < prev - 0.5) {
        var drop = prev - e.hp, big = drop > (e.maxHp || 60) * 0.14;
        W.__patchStats.hits++;
        spawnRing(e.root.position, big);
      }
      TGT.hp[id] = e.hp;
    }
  }

  function showMarker(t) {
    if (!marker) return;
    var p = t.root.position, cam3 = cam;
    var v = vec().set(p.x, p.y + 2.3, p.z);
    v.project(cam3);
    if (v.z > 1) { hideMarker(); return; }
    var x = (v.x * 0.5 + 0.5) * innerWidth, y = (-v.y * 0.5 + 0.5) * innerHeight;
    marker.style.transform = 'translate(-50%,-50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    marker.style.opacity = '1';
  }
  function hideMarker() { if (marker) marker.style.opacity = '0'; }

  // ------------------------------------------------------------------ dom
  function css() {
    var s = document.createElement('style');
    s.textContent = [
      '#auto-atk{display:none!important}',
      /* button layout: صد clear of تفادي so a thumb cannot slide between them, تفادي the bigger
         target, حقيبة untouched. The column is bottom-anchored, so حقيبة keeps its exact spot. */
      '.sys-acts .sys-btn:nth-child(1){margin-bottom:16px}',
      '.sys-acts .sys-btn:nth-child(2){width:68px;height:68px}',
      '.sys-acts .sys-btn:nth-child(2) .lbl{font-size:15px;font-weight:800}',
      '#patch-auto{position:fixed;left:12px;top:86px;z-index:40;display:flex;align-items:center;gap:6px;',
      'padding:9px 13px;border-radius:22px;border:1px solid rgba(255,214,120,.55);background:rgba(20,14,6,.72);',
      'color:#ffd479;font:700 13px/1 system-ui,sans-serif;pointer-events:auto;touch-action:manipulation;',
      'box-shadow:0 6px 16px rgba(0,0,0,.45)}',
      '#patch-auto.on{background:rgba(34,74,40,.82);border-color:rgba(125,255,154,.7);color:#eaffe9}',
      '#patch-auto .dot{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.35)}',
      '#patch-target{position:fixed;left:0;top:0;z-index:39;pointer-events:none;color:#ffd479;font:700 18px/1 system-ui;',
      'text-shadow:0 2px 6px #000;opacity:0;transition:opacity .12s}',
      '#app{pointer-events:none}',
      '.patch-cast{position:fixed;left:0;top:0;z-index:40;pointer-events:none;width:60px;height:9px;',
      'border-radius:5px;background:rgba(6,10,8,.82);border:1px solid rgba(255,206,130,.8);overflow:visible;',
      'box-shadow:0 2px 10px rgba(0,0,0,.6)}',
      '.patch-cast b{position:absolute;left:50%;top:7px;transform:translateX(-50%);color:rgba(255,214,120,.95);',
      'font:700 11px/1 system-ui,sans-serif;text-shadow:0 2px 4px #000}',
      '.patch-cast.hot b{color:#ff6a4a}',
      '.patch-cast i{display:block;height:100%;width:100%;border-radius:4px;background:linear-gradient(90deg,#ffd479,#ffb04a)}',
      '.patch-cast.hot{border-color:rgba(255,120,90,.95)}',
      '.patch-cast.hot i{background:linear-gradient(90deg,#ff9a4a,#ff3a2a)}',
      '.patch-ring{position:fixed;left:0;top:0;z-index:38;pointer-events:none}',
      '.patch-ring i{display:block;width:100%;height:100%;border-radius:50%;',
      'background:radial-gradient(circle,rgba(255,230,160,0) 46%,rgba(255,214,120,.85) 60%,rgba(255,196,90,.95) 68%,rgba(255,150,50,0) 82%)}',
      '.patch-ring i.big{background:radial-gradient(circle,rgba(255,240,210,0) 44%,rgba(255,190,120,.9) 58%,rgba(255,120,60,1) 66%,rgba(255,90,40,0) 82%)}',
      '.mbar{display:none!important}',
      '#patch-target-panel{position:fixed;left:50%;top:74px;transform:translateX(-50%);z-index:41;width:min(184px,47vw);',
      'padding:6px 9px 7px;border-radius:11px;background:rgba(8,16,12,.66);border:1px solid rgba(217,180,90,.42);',
      'box-shadow:0 6px 18px rgba(0,0,0,.45);opacity:0;transition:opacity .18s;pointer-events:none;direction:rtl}',
      '#patch-target-panel.boss{border-color:rgba(255,120,90,.65)}',
      '#patch-target-panel .tp-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px}',
      '#patch-target-panel .tp-name{font:700 12px/1 system-ui,sans-serif;color:#ffe6b8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#patch-target-panel .tp-chip{font:700 9px/1 system-ui,sans-serif;color:#2b1c05;background:#d9b45a;border-radius:8px;padding:2px 5px}',
      '#patch-target-panel.boss .tp-chip{background:#ff9a7a}',
      '#patch-target-panel .tp-bar{height:8px;border-radius:5px;background:rgba(0,0,0,.6);border:1px solid rgba(217,180,90,.35);overflow:hidden}',
      '#patch-target-panel .tp-bar i{display:block;height:100%;width:100%;background:linear-gradient(180deg,#ff9a7a,#b3382a);transition:width .12s linear}',
      '#patch-target-panel .tp-rage{display:none;margin-top:4px}',
      '#patch-target-panel .tp-rage .lbl{font:600 8px/1 system-ui,sans-serif;color:#ffd479;margin-bottom:2px}',
      '#patch-target-panel .tp-rage .tp-bar{height:4px}',
      '#patch-target-panel .tp-rage .tp-bar i{background:linear-gradient(90deg,#8a6a1f,#ffd479)}',
      '#patch-target-panel .tp-rage.hot .tp-bar i{background:linear-gradient(90deg,#ff5a3c,#ffd479)}',
      '#patch-target-panel .tp-pct{font:600 9px/1 ui-monospace,monospace;color:#ffd9a0;text-align:left;margin-top:3px}'
    ].join('');
    document.head.appendChild(s);
  }

  // The game can boot into a saved room with the loading overlay still on screen:
  // the intro is skipped for a saved run, and the only code that removes the
  // overlay hangs off the intro finishing. Result: a live game behind a dead
  // title screen. Clear it whenever the game is actually running.
  function unstickOverlay() {
    var ov = document.getElementById('overlay');
    if (!ov || !W.__ready) return;
    if (W.__camMode === 'cine') return;
    if (document.querySelector('.cine-root.gate')) return;   // the intro gate owns the screen
    ov.classList.add('gone');
    setTimeout(function () { if (ov.parentNode) ov.remove(); }, 700);
    try { if (W.__systems && W.__systems.onStart) W.__systems.onStart(); } catch (e) {}
    try { if (W.__audio && W.__audio.init) W.__audio.init(); } catch (e) {}
    note('overlay unstuck');
  }

  function mount() {
    css();
    btn = document.createElement('button');
    btn.id = 'patch-auto';
    btn.innerHTML = '<span class="dot"></span><span class="lbl">تلقائي</span>';
    btn.addEventListener('click', function (e) { e.preventDefault(); e.stopPropagation(); setAuto(!AUTO.on); });
    document.body.appendChild(btn);
    marker = document.createElement('div');
    marker.id = 'patch-target';
    marker.textContent = '▼';
    document.body.appendChild(marker);
    tpanel = document.createElement('div');
    tpanel.id = 'patch-target-panel';
    tpanel.innerHTML =
      '<div class="tp-top"><span class="tp-name"></span><span class="tp-chip"></span></div>' +
      '<div class="tp-bar"><i></i></div>' +
      '<div class="tp-rage"><div class="lbl">الغضب</div><div class="tp-bar"><i></i></div></div>' +
      '<div class="tp-pct"></div>';
    document.body.appendChild(tpanel);
    tName = tpanel.querySelector('.tp-name');
    tChip = tpanel.querySelector('.tp-chip');
    tFill = tpanel.querySelector('.tp-bar i');
    tPct = tpanel.querySelector('.tp-pct');
    tRageWrap = tpanel.querySelector('.tp-rage');
    tRageFill = tpanel.querySelector('.tp-rage .tp-bar i');
    tRageTxt = tpanel.querySelector('.tp-rage .lbl');
    var joy = document.querySelector('.joy');
    if (joy) {
      ['touchstart', 'pointerdown'].forEach(function (ev) {
        joy.addEventListener(ev, function () { AUTO.manualT = performance.now(); stopDrive(); }, { passive: true });
      });
    }
    syncBuiltin();
    paintBtn();
    setInterval(tick, 60);
    // The opening cinematic runs 28 s of game time, blocks movement, and its only exit is a
    // small "تخطي" button in the top-left. A first-time player taps, nothing moves, and reads
    // the game as broken with no monsters. Any tap now ends the intro.
    // armed only once the intro has been up for a moment, so the tap that starts the game
    // does not eat the intro - but any later tap ends it
    var introSince = 0;
    setInterval(function () {
      var b = document.querySelector('.cine-skip');
      var up = !!(b && b.offsetParent !== null);
      if (!up) { introSince = 0; return; }
      if (!introSince) { introSince = performance.now(); return; }
      if (performance.now() - introSince > 800 && !window.__introArm) {
        window.__introArm = true;
        document.addEventListener('pointerdown', function () {
          var s = document.querySelector('.cine-skip');
          if (s && s.offsetParent !== null) { try { s.click(); } catch (e) {} }
        }, true);
      }
    }, 250);
    try { stampTick(); } catch (e) {}   // label + frame readout must exist before the game starts
    unstickOverlay();
    var unstickN = 0;
    var unstickTimer = setInterval(function () { unstickOverlay(); if (++unstickN > 24) clearInterval(unstickTimer); }, 400);
    W.addEventListener('pointerdown', function () { setTimeout(unstickOverlay, 60); }, true);
    note('patch mounted');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
