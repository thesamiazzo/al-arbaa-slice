/* Al-Arbaa — character art module.
 * Dresses the rigged hero and the enemy clones with real materials and
 * silhouette props, without touching gameplay code. Everything here is
 * generated in code: no third-party mesh or texture is added by this file.
 *
 *
 * ADDRESSING, read this before reading a render. Every dress pass here works by
 * matching mesh names on whatever rig the build ships. When the hero was replaced
 * (v97, Quaternius Warrior) none of the old names existed any more, so the module
 * stopped addressing anything and the hero rendered bare white and grey. It looked
 * exactly like a materials bug and cost the lead a session chasing shading. If the
 * hero ever looks untinted again, check roleOf() against the live mesh names first.
 *
 * Public API: window.__art.apply(classKey[, {enemiesOnly:true}]), window.__art.shapeEnemies(),
 *              window.__art.classes, window.__art.enemies
 */
(function () {
  'use strict';
  if (window.__art) return;

  // ---------------------------------------------------------------- palette
  // One row per roster class. metal = plate, metalDark = recessed plate,
  // cloth = gambeson/tabard, clothDark = trousers, leather = straps/boots,
  // trim = bright edge metal, gem = single saturated accent, cape/plume = cloth.
  var CLASSES = {
    gold: { ar: 'الفارس الذهبي', metal: 0xf7d264, metalDark: 0x8a6a1e, cloth: 0x2a2320, clothDark: 0x1a1714,
      leather: 0x3a2817, trim: 0xfff2c4, gem: 0x6ae8f2, cape: 0x252c1d, plume: 0xf6f2e6,
      weapon: 'swordshield', silhouette: 'plume+cape+kiteshield', cavity: 0.88 },
    blue: { ar: 'الفارس الأزرق', metal: 0xc6d5e6, metalDark: 0x7d92ad, cloth: 0x1e4177, clothDark: 0x122a4d,
      leather: 0x333b48, trim: 0xeef5ff, gem: 0x54a9ff, cape: 0x16233d, plume: 0xa9d8ff,
      weapon: 'greatsword', silhouette: 'horned great-helm+longblade' },
    guardian: { ar: 'الحامي', metal: 0xa4aba3, metalDark: 0x5c615c, cloth: 0x2f5f3d, clothDark: 0x1d3b27,
      leather: 0x4a3b26, trim: 0xdec67c, gem: 0x8dffb2, cape: 0x2b4433, plume: 0x000000,
      weapon: 'towershield', silhouette: 'tower shield+warhammer' },
    ranger: { ar: 'الرامي', metal: 0x9c7b3f, metalDark: 0x6b5327, cloth: 0x5e6b33, clothDark: 0x3f4822,
      leather: 0x53381f, trim: 0xe6d6ab, gem: 0x63e0c8, cape: 0x49542d, plume: 0x000000,
      weapon: 'bow', headgear: 'hood', silhouette: 'longbow+quiver+hood' },
    healer: { ar: 'المعالج', metal: 0xdcd5c1, metalDark: 0xa89f88, cloth: 0xf2ede1, clothDark: 0xd6cebb,
      leather: 0x7a6549, trim: 0xecd28d, gem: 0x82f4e6, cape: 0x93aca2, plume: 0x000000,
      weapon: 'staff', headgear: 'hood', silhouette: 'glowing staff+halo' },
    spear: { ar: 'فارس الرمح', metal: 0xb28c5c, metalDark: 0x6e4e2c, cloth: 0x7c202b, clothDark: 0x4e1219,
      leather: 0x4a3320, trim: 0xe9c97e, gem: 0xff9a5a, cape: 0x6d1d26, plume: 0xe0b14a,
      weapon: 'spear', silhouette: 'tall spear+round shield+crest' },
    swordmaster: { ar: 'سيد السيف', metal: 0x939cab, metalDark: 0x4c5462, cloth: 0x2b2334, clothDark: 0x171220,
      leather: 0x2e2531, trim: 0xcdd3de, gem: 0xb47bff, cape: 0x2c2138, plume: 0x000000,
      weapon: 'dualswords', headgear: 'hood', silhouette: 'twin blades+scarf' }
  };

  // ------------------------------------------------------------ constructors
  var K = {};
  var scene = null, hero = null;

  // The page keeps its three namespace on window.__THREE__. Toon shading is what
  // Aura Kingdom uses; physical metal is what made this read as assembled plastic.
  function THREE_() { return window.__THREE__ || window.__THREE || null; }
  var GRAD = null;
  function ramp() {
    var T = THREE_();
    if (!T || !T.DataTexture || GRAD) return GRAD;
    var d = new Uint8Array([38, 38, 38, 255, 84, 84, 84, 255, 132, 132, 132, 255, 182, 182, 182, 255]);
    var t = new T.DataTexture(d, 4, 1, T.RGBAFormat);
    t.minFilter = T.NearestFilter; t.magFilter = T.NearestFilter; t.needsUpdate = true;
    GRAD = t;
    return GRAD;
  }
  // A flat toon material when the bundle exposes it, otherwise the material the
  // scene already uses, so this never breaks a build that cannot reach three.
  function blankMat(noRamp) {
    // Only ever the material class the live scene already uses. Constructing a
    // material from window.__THREE__ risks a second three instance, and a
    // material the renderer cannot program throws on every frame.
    var m = new K.Mat({ color: 0xffffff });
    // Toon ramp: quantise the lit colour into four bands inside the shader of a
    // material the renderer already owns. No new classes, no second instance.
    if (noRamp) return m;
    m.onBeforeCompile = function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace(
        '#include <dithering_fragment>',
        '#include <dithering_fragment>\n' +
        '\tfloat artL = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));\n' +
        '\tfloat artQ = floor(artL * 5.0 + 0.5) / 5.0;\n' +
        '\tgl_FragColor.rgb *= mix(1.0, artQ / max(artL, 0.001), 0.8);'
      );
    };
    return m;
  }

  function collect() {
    var g = null, m = null, plain = null, light = null;
    scene.traverse(function (o) {
      if (o.geometry) {
        K[o.geometry.type] = o.geometry.constructor;
        if (!g && o.geometry.attributes && o.geometry.attributes.position) g = o.geometry;
      }
      if (o.isMesh) {
        if (!m) m = o;
        // Never take a skinned mesh as the template for generated props: a
        // SkinnedMesh built without a skeleton throws inside the render traverse.
        if (!plain && !o.isSkinnedMesh) plain = o;
      }
      if (o.isLight && !light) light = o;
      if (o.isBone && !K.Bone) K.Bone = o.constructor;
    });
    K.F32 = g.attributes.position.constructor;
    K.Geo = g.constructor;
    K.Mesh = (plain || m).constructor;
    if (K.Mesh && K.Mesh.prototype && K.Mesh.prototype.isSkinnedMesh) {
      K.Mesh = Object.getPrototypeOf(K.Mesh.prototype).constructor;
    }
    K.Mat = m.material.constructor;
    K.Group = hero.root.constructor;
    K.V3 = hero.root.position.constructor;
    K.M4 = hero.root.matrixWorld.constructor;
    K.Q = hero.root.quaternion.constructor;
    K.E = hero.root.rotation.constructor;
    K.Color = m.material.color.constructor;
    K.Light = light ? light.constructor : null;
    K.UV = g.attributes.uv ? g.attributes.uv.constructor : null;
  }

  // ------------------------------------------------------------- primitives
  function geo(positions, normals, uvs, indices) {
    var g = new K.Geo();
    g.setAttribute('position', new K.F32(new Float32Array(positions), 3));
    g.setAttribute('normal', new K.F32(new Float32Array(normals), 3));
    g.setAttribute('uv', new K.F32(new Float32Array(uvs), 2));
    g.setIndex(indices);
    return g;
  }

  // Flat prism from a 2D outline in XY, extruded along Z. Good for shields,
  // blades, crests and armour plates. Outline must be star-shaped (fan works).
  function prism(pts, depth, zOff) {
    var z0 = -depth / 2 + (zOff || 0), z1 = depth / 2 + (zOff || 0);
    var cx = 0, cy = 0, i;
    for (i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= pts.length; cy /= pts.length;
    var P = [], N = [], U = [], I = [];
    function tri(a, b, c, n) {
      var base = P.length / 3;
      [a, b, c].forEach(function (v) {
        P.push(v[0], v[1], v[2]); N.push(n[0], n[1], n[2]); U.push(v[0] * 2 + 0.5, v[1] * 2 + 0.5);
      });
      I.push(base, base + 1, base + 2);
    }
    for (i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      tri([cx, cy, z1], [a[0], a[1], z1], [b[0], b[1], z1], [0, 0, 1]);
      tri([cx, cy, z0], [b[0], b[1], z0], [a[0], a[1], z0], [0, 0, -1]);
    }
    for (i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length];
      var dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
      var nx = dy / L, ny = -dx / L;
      var base = P.length / 3;
      [[p[0], p[1], z1], [q[0], q[1], z1], [q[0], q[1], z0], [p[0], p[1], z0]].forEach(function (v) {
        P.push(v[0], v[1], v[2]); N.push(nx, ny, 0); U.push(v[0] * 2 + 0.5, v[2] * 2 + 0.5);
      });
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return geo(P, N, U, I);
  }

  // Like prism, but the front face is domed forward: gives shields and blades a
  // real cross-section instead of reading as a flat card.
  function dome(pts, depth, bulge) {
    var z0 = -depth / 2, z1 = depth / 2 + bulge;
    var cx = 0, cy = 0, i;
    for (i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; }
    cx /= pts.length; cy /= pts.length;
    var P = [], N = [], U = [], I = [];
    function tri(a, b, c, n) {
      var base = P.length / 3;
      [a, b, c].forEach(function (v) { P.push(v[0], v[1], v[2]); N.push(n[0], n[1], n[2]); U.push(v[0] * 2 + 0.5, v[1] * 2 + 0.5); });
      I.push(base, base + 1, base + 2);
    }
    for (i = 0; i < pts.length; i++) {
      var a = pts[i], b = pts[(i + 1) % pts.length];
      tri([cx, cy, z1], [a[0], a[1], z1 - bulge], [b[0], b[1], z1 - bulge], [0, 0, 1]);
      tri([cx, cy, z0], [b[0], b[1], z0], [a[0], a[1], z0], [0, 0, -1]);
    }
    for (i = 0; i < pts.length; i++) {
      var p = pts[i], q = pts[(i + 1) % pts.length];
      var dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
      var nx = dy / L, ny = -dx / L, base = P.length / 3;
      [[p[0], p[1], z1 - bulge], [q[0], q[1], z1 - bulge], [q[0], q[1], z0], [p[0], p[1], z0]].forEach(function (v) {
        P.push(v[0], v[1], v[2]); N.push(nx, ny, 0); U.push(v[0] * 2 + 0.5, v[2] * 2 + 0.5);
      });
      I.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    var g = geo(P, N, U, I);
    g.computeVertexNormals();
    return g;
  }

  // Hanging cloth: rows of quads, width tapering, with a forward bend and a
  // ragged hem so capes and tabards do not read as cardboard.
  function cloth(w0, w1, h, rows, bend, hem, pleat) {
    var P = [], N = [], U = [], I = [];
    var cols = 6;
    for (var r = 0; r <= rows; r++) {
      var t = r / rows, w = w0 + (w1 - w0) * t, y = -h * t, z = bend * t * t;
      for (var c = 0; c <= cols; c++) {
        var u = c / cols, x = (u - 0.5) * w;
        var ragged = (r === rows && hem) ? (Math.sin(u * Math.PI * 5) * hem) : 0;
        // wrap the sheet around the body and let the sides curl forward
        var curl = -Math.pow(Math.abs(u - 0.5) * 2, 2) * 0.09;
        var fold = pleat ? Math.sin(u * Math.PI * 3) * pleat * (0.25 + t) : 0;
        P.push(x, y - ragged, z + curl + fold + Math.sin(u * Math.PI * 2) * 0.012);
        N.push(0, 0, 1); U.push(u, 1 - t);
      }
    }
    var stride = cols + 1;
    for (var rr = 0; rr < rows; rr++) {
      for (var cc = 0; cc < cols; cc++) {
        var a = rr * stride + cc, b = a + 1, d = a + stride, e = d + 1;
        I.push(a, d, b, b, d, e);
      }
    }
    var g = geo(P, N, U, I);
    g.computeVertexNormals();
    return g;
  }

  function box(w, h, d) { return new K.BoxGeometry(w, h, d); }
  function cyl(rt, rb, h, s) { return new K.CylinderGeometry(rt, rb, h, s || 10); }
  function cone(r, h, s) { return new K.ConeGeometry(r, h, s || 10); }
  function sph(r, s) { return new K.SphereGeometry(r, s || 12, (s || 12) - 2); }
  function torus(r, t, arc) { return new K.TorusGeometry(r, t, 6, 16, arc || Math.PI * 2); }

  // --------------------------------------------------------------- materials
  var MATS = {};
  function mat(def, role) {
    var key = role;
    if (MATS[key]) return MATS[key];
    var m = blankMat();
    m.map = null;
    if (role === 'metal') { m.color.setHex(def.metal); m.metalness = 1; m.roughness = 0.24; m.envMapIntensity = 1.5; }
    else if (role === 'metalDark') { m.color.setHex(def.metalDark); m.metalness = 1; m.roughness = 0.34; m.envMapIntensity = 1.2; }
    else if (role === 'trim') { m.color.setHex(def.trim); m.metalness = 1; m.roughness = 0.16; m.envMapIntensity = 1.8; }
    else if (role === 'cloth') { m.color.setHex(def.cloth); m.metalness = 0; m.roughness = 0.88; }
    else if (role === 'clothDark') { m.color.setHex(def.clothDark); m.metalness = 0; m.roughness = 0.9; }
    else if (role === 'leather') { m.color.setHex(def.leather); m.metalness = 0.05; m.roughness = 0.68; }
    else if (role === 'cape' || role === 'capeD') {
      var cc = new K.Color(def.cape);
      cc.multiplyScalar(role === 'capeD' ? 0.52 : 0.74);
      m.color.copy(cc); m.metalness = 0; m.roughness = 0.92; m.side = 2;
    }
    else if (role === 'crestMetal') {
      // metalness 1 mirrors the bright environment and turns gold into white
      m.color.setHex(def.metal); m.metalness = 0.35; m.roughness = 0.45; m.envMapIntensity = 0.35;
    }
    else if (role === 'crestDark') {
      m.color.setHex(def.metalDark); m.metalness = 0.16; m.roughness = 0.66; m.envMapIntensity = 0.22;
    }
    else if (role === 'visorDark') {
      m.color.setHex(0x14100c); m.metalness = 0.05; m.roughness = 0.88; m.envMapIntensity = 0.08;
    }
    else if (role === 'plume') { m.color.setHex(def.plume || 0xf0ece0); m.metalness = 0; m.roughness = 0.95; }
    else if (role === 'gem') {
      m.color.setHex(def.gem); m.metalness = 0.1; m.roughness = 0.2;
      m.emissive = new K.Color(def.gem); m.emissiveIntensity = 1.35;
    }
    else if (role === 'steel') {
      // plate that reads as steel without mirroring the environment: metalness 1
      // turns a flat breastplate into a white panel under the room's key light
      m.color.setHex(0x4a5058); m.metalness = 0.12; m.roughness = 0.74; m.envMapIntensity = 0.25;
    }
    else if (role === 'eyeGlow') {
      m.color.setHex(0xff5a18); m.metalness = 0; m.roughness = 0.5;
      m.emissive = new K.Color(0xff3c10); m.emissiveIntensity = 1.2;
    }
    else if (role === 'skin') { m.color.setHex(0xe9b98d); m.metalness = 0; m.roughness = 0.62; }
    else if (role === 'hair') { m.color.setHex(0x241a12); m.metalness = 0; m.roughness = 0.7; }
    else if (role === 'eye') { m.color.setHex(0x0d0d12); m.metalness = 0.2; m.roughness = 0.25; }
    else if (role === 'wood') { m.color.setHex(0x4a2f1c); m.metalness = 0; m.roughness = 0.8; }
    else if (role === 'bone') { m.color.setHex(0xd9cfb2); m.metalness = 0; m.roughness = 0.55; }
    else if (role === 'void') { m.color.setHex(0x0b0d10); m.metalness = 0.1; m.roughness = 0.9; m.side = 2; }
    else if (role === 'evilGem') {
      m.color.setHex(def.gem); m.metalness = 0.2; m.roughness = 0.3;
      m.emissive = new K.Color(def.gem); m.emissiveIntensity = 2.2;
    }
    m.needsUpdate = true;
    MATS[key] = m;
    return m;
  }

  function part(g, material) {
    var mesh = new K.Mesh(g, material);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;   // code-built props: no bounding-sphere work, no culling crash
    return mesh;
  }

  // ---------------------------------------------------------------- mounting
  // Place obj at a position/orientation expressed in MODEL space, parented to
  // a bone. Removes all guesswork about each bone's local axes.
  var MODEL = null, MOUNTED = [];
  function mount(bone, obj, pos, rot) {
    // A freshly cloned skeleton can be missing a bone, a parent chain or a world
    // matrix for a frame. None of that is worth a thrown exception: skip the prop.
    var model = MODEL;
    if (!bone || !obj || !model || !bone.matrixWorld || !model.matrixWorld) return null;
    if (pos && (pos.length < 3 || pos[0] !== pos[0])) return null;
    if (obj.geometry && obj.geometry.attributes && !obj.geometry.attributes.position) return null;
    try {
      model.updateWorldMatrix(true, true);
      var boneInModel = new K.M4().copy(model.matrixWorld).invert().multiply(bone.matrixWorld);
      var want = new K.M4().compose(
        new K.V3(pos[0], pos[1], pos[2]),
        new K.Q().setFromEuler(new K.E(rot ? rot[0] : 0, rot ? rot[1] : 0, rot ? rot[2] : 0)),
        new K.V3(1, 1, 1));
      var local = boneInModel.invert().multiply(want);
      local.decompose(obj.position, obj.quaternion, obj.scale);
      if (!obj.position || obj.position.x !== obj.position.x) return null;
      bone.add(obj);
      obj.userData.artProp = true;
      (MODEL.userData.artProps = MODEL.userData.artProps || []).push(obj);
    } catch (e) {
      return null;
    }
    return obj;
  }

  // ------------------------------------------------------------- prop kits
  function propKit(def, model) {
    var G = new K.Group();
    var by = function (obj) { obj.userData.model = model; return obj; };

    // ---- weapon in the right hand -------------------------------------
    var wp = new K.Group();
    if (def.weapon === 'swordshield' || def.weapon === 'dualswords') {
      var bladeO = [[0, 0.52], [0.035, 0.42], [0.032, -0.30], [0, -0.42], [-0.032, -0.30], [-0.035, 0.42]];
      wp.add(part(dome(bladeO, 0.014, 0.016), mat(def, 'metal')));
      var edge = part(dome(bladeO.map(function (p) { return [p[0] * 1.3, p[1] * 1.05]; }), 0.006, 0.002), mat(def, 'trim'));
      edge.position.z = -0.008; wp.add(edge);
      var g1 = part(box(0.24, 0.03, 0.045), mat(def, 'trim'));
      g1.position.y = -0.02; wp.add(g1);
      var grip = part(cyl(0.021, 0.023, 0.16, 8), mat(def, 'leather'));
      grip.position.y = -0.11; wp.add(grip);
      var pom = part(sph(0.035, 8), mat(def, 'metal'));
      pom.position.y = -0.2; wp.add(pom);
      var gem = part(new K.OctahedronGeometry(0.032, 0), mat(def, 'gem'));
      gem.position.y = 0.05; wp.add(gem);
    } else if (def.weapon === 'greatsword') {
      var bladeG = [[0, 0.78], [0.052, 0.62], [0.05, -0.34], [0, -0.52], [-0.05, -0.34], [-0.052, 0.62]];
      wp.add(part(dome(bladeG, 0.018, 0.022), mat(def, 'metal')));
      var edgeG = part(dome(bladeG.map(function (p) { return [p[0] * 1.28, p[1] * 1.05]; }), 0.008, 0.003), mat(def, 'trim'));
      edgeG.position.z = -0.01; wp.add(edgeG);
      var g2 = part(box(0.34, 0.035, 0.06), mat(def, 'trim'));
      g2.position.y = -0.03; wp.add(g2);
      var grip2 = part(cyl(0.024, 0.026, 0.24, 8), mat(def, 'leather'));
      grip2.position.y = -0.17; wp.add(grip2);
      var pom2 = part(sph(0.04, 8), mat(def, 'trim'));
      pom2.position.y = -0.3; wp.add(pom2);
      var gem2 = part(new K.OctahedronGeometry(0.036, 0), mat(def, 'gem'));
      gem2.position.y = 0.08; wp.add(gem2);
    } else if (def.weapon === 'spear') {
      var shaft = part(cyl(0.018, 0.022, 2.35, 8), mat(def, 'wood'));
      shaft.position.y = 0.35; wp.add(shaft);
      var leaf = part(prism([[0, 0.34], [0.045, 0.13], [0.03, -0.02], [0, -0.06], [-0.03, -0.02], [-0.045, 0.13]], 0.014), mat(def, 'trim'));
      leaf.position.y = 1.42; wp.add(leaf);
      var coll = part(cyl(0.028, 0.028, 0.05, 8), mat(def, 'metal'));
      coll.position.y = 1.24; wp.add(coll);
      var tass = part(cone(0.05, 0.16, 8), mat(def, 'cape'));
      tass.position.y = 1.16; tass.rotation.x = Math.PI; wp.add(tass);
    } else if (def.weapon === 'staff') {
      var st = part(cyl(0.017, 0.021, 1.75, 8), mat(def, 'wood'));
      st.position.y = 0.42; wp.add(st);
      var orb = part(sph(0.085, 14), mat(def, 'gem'));
      orb.position.y = 1.34; wp.add(orb);
      var ring = part(torus(0.13, 0.012, Math.PI * 2), mat(def, 'trim'));
      ring.position.y = 1.34; ring.rotation.x = Math.PI / 2; wp.add(ring);
      var ring2 = part(torus(0.1, 0.01, Math.PI * 2), mat(def, 'trim'));
      ring2.position.y = 1.34; ring2.rotation.y = Math.PI / 2; wp.add(ring2);
      var claw = part(cone(0.055, 0.16, 6), mat(def, 'trim'));
      claw.position.y = 1.47; wp.add(claw);
    } else if (def.weapon === 'bow') {
      var arc = part(torus(0.52, 0.026, Math.PI * 1.05), mat(def, 'wood'));
      arc.rotation.z = -Math.PI * 0.52; wp.add(arc);
      var tipA = part(cone(0.03, 0.1, 6), mat(def, 'trim')); tipA.position.set(0.03, 0.5, 0); wp.add(tipA);
      var tipB = part(cone(0.03, 0.1, 6), mat(def, 'trim')); tipB.position.set(0.03, -0.5, 0); tipB.rotation.z = Math.PI; wp.add(tipB);
      var string = part(cyl(0.004, 0.004, 1.0, 4), mat(def, 'trim'));
      string.position.set(0.03, 0, 0); wp.add(string);
      var gripB = part(cyl(0.028, 0.028, 0.18, 8), mat(def, 'leather'));
      gripB.position.set(-0.02, 0, 0); gripB.rotation.z = Math.PI / 2; wp.add(gripB);
    } else if (def.weapon === 'towershield') {
      var hs = part(cyl(0.024, 0.028, 1.0, 8), mat(def, 'wood'));
      hs.position.y = 0.34; wp.add(hs);
      var head = part(box(0.2, 0.26, 0.2), mat(def, 'metal'));
      head.position.y = 0.92; wp.add(head);
      for (var i = 0; i < 4; i++) {
        var sp = part(cone(0.045, 0.1, 5), mat(def, 'metalDark'));
        sp.position.set(Math.cos(i * 1.57) * 0.11, 0.92, Math.sin(i * 1.57) * 0.11);
        sp.rotation.z = Math.cos(i * 1.57) * -1.57; sp.rotation.x = Math.sin(i * 1.57) * 1.57;
        wp.add(sp);
      }
      var hgem = part(new K.OctahedronGeometry(0.03, 0), mat(def, 'gem'));
      hgem.position.set(0, 0.92, 0.11); wp.add(hgem);
    }
    G.add(wp);
    G.userData.weapon = wp;

    // ---- left hand ----------------------------------------------------
    var L = new K.Group();
    if (def.weapon === 'swordshield' || def.weapon === 'spear') {
      var shield = new K.Group();
      shield.scale.setScalar(0.88);
      var outline;
      if (def.weapon === 'spear') {
        // round shield: a true circle, so it never reads as a box
        outline = [];
        for (var ci = 0; ci < 16; ci++) {
          var ca = ci / 16 * Math.PI * 2 + Math.PI * 0.5;
          outline.push([Math.cos(ca) * 0.25, Math.sin(ca) * 0.25]);
        }
      } else {
        // heater: straight top, straight shoulders, tapering to a point
        outline = [[0, 0.30], [0.26, 0.29], [0.27, 0.08], [0.21, -0.10],
                   [0.11, -0.26], [0, -0.42], [-0.11, -0.26], [-0.21, -0.10],
                   [-0.27, 0.08], [-0.26, 0.29]];
      }
      // no full-face trim plate: it covered the shield and read as white card
      // the dome faces the rear-quarter light the default camera looks from, so a
      // metalness-1 surface there mirrors the brazier and blows out to near white;
      // this one keeps its own matte-ish material so it holds a8812c at that angle
      var fieldMat = mat(def, 'metalDark').clone();
      fieldMat.metalness = 0.22; fieldMat.roughness = 0.74; fieldMat.envMapIntensity = 0.3;
      var field = part(dome(outline, 0.045, 0.030), fieldMat);
      shield.add(field);
      var face = part(dome(outline.map(function (p) { return [p[0] * 0.90, p[1] * 0.90]; }), 0.05, 0.028), mat(def, 'cloth'));
      face.position.z = -0.07; shield.add(face);
      // one small jewel on the field and nothing else: a boss sphere and a cross
      // of two boxes read as a lump and a gold cross swallowing the field
      var sgem = part(new K.OctahedronGeometry(0.024, 0), mat(def, 'gem'));
      sgem.position.z = -0.115; shield.add(sgem);
      L.add(shield);
    } else if (def.weapon === 'towershield') {
      var ts = new K.Group();
      var o2 = [[0, 0.47], [0.19, 0.45], [0.30, 0.35], [0.31, -0.24], [0.20, -0.40], [0, -0.48],
                [-0.20, -0.40], [-0.31, -0.24], [-0.30, 0.35], [-0.19, 0.45]];
      ts.add(part(dome(o2.map(function (p) { return [p[0] * 1.07, p[1] * 1.07]; }), 0.035, 0.01), mat(def, 'trim')));
      ts.add(part(dome(o2, 0.04, 0.03), mat(def, 'metal')));
      for (var r = -1; r <= 1; r++) {
        var rib = part(box(0.035, 0.8, 0.02), mat(def, 'trim'));
        rib.position.set(r * 0.16, 0, 0.03); ts.add(rib);
      }
      var tgem = part(new K.OctahedronGeometry(0.05, 0), mat(def, 'gem'));
      tgem.position.z = 0.05; ts.add(tgem);
      L.add(ts);
    } else if (def.weapon === 'dualswords') {
      var w2 = wp.clone();
      w2.scale.setScalar(0.92);
      L.add(w2);
    }
    G.add(L);
    G.userData.offhand = L;

    // ---- back: cape / quiver / tabard --------------------------------
    var B = new K.Group();
    if (def.cape) {
      // value split: the centre panel darker than the side panels, so the
      // pleats read without relying on the light finding a fold
      [[-0.20, 0.24, 'cape', -0.02], [0, 0.26, 'capeD', 0.025], [0.20, 0.24, 'cape', -0.02]]
        .forEach(function (pn, pi) {
          var panel = part(cloth(pn[1] * 0.86, pn[1] * 1.30, 0.98 - Math.abs(pi - 1) * 0.04, 10, 0.20, 0.09, 0.03), mat(def, pn[2]));
          panel.position.set(pn[0], 0, pn[3]);
          B.add(panel);
        });
      var liner = part(cloth(0.30, 0.56, 0.94, 10, 0.18, 0.07, 0.05), mat(def, 'clothDark'));
      liner.position.z = -0.035; B.add(liner);
      var collar = part(cloth(0.30, 0.40, 0.20, 3, 0.03, 0, 0.02), mat(def, 'clothDark'));
      collar.position.z = 0.035; B.add(collar);
      // two hanging corner folds so the hem is not one flat edge
      [1, -1].forEach(function (sd) {
        var fl = part(cloth(0.10, 0.16, 0.42, 4, 0.05, 0.04, 0.03), mat(def, 'cape'));
        fl.position.set(sd * 0.24, -0.56, 0.06);
        fl.rotation.z = sd * 0.14;
        B.add(fl);
      });
    }
    if (def.weapon === 'bow') {
      var q = part(cyl(0.06, 0.05, 0.36, 8), mat(def, 'leather'));
      q.position.set(-0.14, -0.1, -0.05); q.rotation.z = 0.35; B.add(q);
      for (var a = 0; a < 3; a++) {
        var ar = part(cyl(0.007, 0.007, 0.44, 4), mat(def, 'wood'));
        ar.position.set(-0.14 + a * 0.03, 0.1, -0.05); ar.rotation.z = 0.35; B.add(ar);
        var fl = part(cone(0.026, 0.08, 5), mat(def, 'cape'));
        fl.position.set(-0.06 + a * 0.03, 0.3, -0.05); fl.rotation.z = 0.35; B.add(fl);
      }
    }
    G.add(B);

    // ---- head: crest / plume / halo ----------------------------------
    var H = new K.Group();
    if (def.plume) {
      // a single swept crest blade: thin across the head, tall fore-aft, so it
      // is the same object from the front, the side and from behind
      // curved back, short: a crest, not a plank
      var crestO = [[0.05, 0.17], [0.10, 0.11], [0.11, 0.02], [0.08, -0.06],
                    [0.02, -0.09], [-0.04, -0.06], [-0.05, 0.03], [-0.02, 0.12]];
      var crestW = [[0, 0.20], [0.045, 0.15], [0.062, 0.06], [0.050, -0.02],
                    [0.028, -0.07], [0, -0.09], [-0.028, -0.07], [-0.050, -0.02],
                    [-0.062, 0.06], [-0.045, 0.15]];
      var wide = part(prism(crestW, 0.034), mat(def, 'crestDark'));
      wide.name = 'art.crest';
      wide.position.set(0, 0.075, 0.005);
      H.add(wide);
      var wideEdge = part(prism(crestW.map(function (q) { return [q[0] * 1.10, q[1] * 1.08]; }), 0.016), mat(def, 'crestMetal'));
      wideEdge.position.set(0, 0.072, 0.005);
      H.add(wideEdge);
      var swept = part(prism(crestO, 0.030), mat(def, 'crestMetal'));
      swept.name = 'art.crest';
      swept.rotation.y = Math.PI / 2; swept.rotation.x = -0.18;
      swept.position.set(0, 0.072, 0.01);
      H.add(swept);
    }
    if (def.weapon === 'greatsword') {
      var hn1 = part(cone(0.045, 0.26, 6), mat(def, 'metal'));
      hn1.position.set(0.13, 0.06, 0); hn1.rotation.z = -0.9; H.add(hn1);
      var hn2 = part(cone(0.045, 0.26, 6), mat(def, 'metal'));
      hn2.position.set(-0.13, 0.06, 0); hn2.rotation.z = 0.9; H.add(hn2);
    }
    if (def.weapon === 'staff') {
      var halo = part(torus(0.17, 0.012, Math.PI * 2), mat(def, 'gem'));
      halo.rotation.x = Math.PI / 2; halo.position.y = 0.26; H.add(halo);
    }
    G.add(H);
    G.userData.back = B;
    G.userData.head = H;
    return G;
  }

  // Position of a bone expressed in model space, at the current pose.
  function boneModelPos(bone) {
    if (!bone) return new K.V3(0, 0, 0);
    MODEL.updateWorldMatrix(true, true);
    var v = new K.V3().setFromMatrixPosition(bone.matrixWorld);
    v.applyMatrix4(new K.M4().copy(MODEL.matrixWorld).invert());
    return v;
  }

  // ------------------------------------------------------- body materials
  function roleOf(name) {
    if (!name) return null;
    // the rebuilt knight (hero_knight.glb): every mesh is named Knight_<Role>_<part>
    if (/^Knight_Gold_/.test(name)) return 'crestMetal';   // gold that does not turn white
    if (/^Knight_GoldDark_Helm_/.test(name)) return 'visorDark';  // lower helm = visor, not bronze
    if (/^Knight_GoldDark_/.test(name)) return 'crestDark';
    if (/^Knight_Steel_/.test(name)) return 'steel';
    if (/^Knight_Cloth_/.test(name)) return 'clothDark';
    if (/^Knight_Leather_/.test(name)) return 'leather';
    if (/^Knight_Visor_/.test(name)) return null;          // its own near-black material
    if (/^Knight_Eye_/.test(name)) return 'eyeGlow';
    if (/^Knight_Body_/.test(name)) return 'clothDark';   // padded under-layer the plates sit on
    if (/^Knight_Skin_/.test(name)) return 'skin';         // neck and skull under the helm
    if (/^SuperHero_Male/.test(name)) return 'clothDark';
    if (/Eyebrow/.test(name)) return 'hair';
    if (/Eyes/.test(name)) return 'eye';
    if (/Hood/.test(name)) return 'cloth';
    if (/Pauldron/.test(name)) return 'metal';
    if (/Bracer/.test(name)) return 'metalDark';
    if (/KneePads/.test(name)) return 'metal';
    if (/Boots/.test(name)) return 'leather';
    if (/Belts/.test(name)) return 'leather';
    if (/Legs/.test(name)) return 'clothDark';
    if (/Arms_Elf|Arms_Elf_Male_Body/.test(name)) return 'skin';
    if (/SuperHero_Male/.test(name)) return 'skin';
    if (/Body_Male_Ranger_Body/.test(name)) return 'cloth';
    // v115 hero (Quaternius Warrior + helm built to the rig)
    if (/Visor/i.test(name)) return null;          // the helm's own dark visor, left alone
    if (/HeroHelm/i.test(name)) return 'metal';
    if (/ShoulderPad/i.test(name)) return 'metalDark';
    if (/Warrior_Sword|Sword/i.test(name)) return 'trim';
    if (/^Face$/.test(name)) return 'skin';
    if (/Warrior_Body/i.test(name)) return 'cloth';
    return null;
  }

  function dressBody(model, def) {
    model.traverse(function (o) {
      if (!o.isMesh) return;
      if (o.visible === false) return;   // the rig hides Face while the helm is worn
      var role = roleOf(o.name);
      if (!role) return;
      var m = o.material;
      if (!m || Array.isArray(m) || !m.color) return;
      // keep the shipped texture before it is replaced: it carries the painted face
      if (!o.userData.origMap && m.map) o.userData.origMap = m.map;
      m.map = null;
      if (role === 'metal') { m.color.setHex(def.metal); m.metalness = 1; m.roughness = 0.26; m.envMapIntensity = 1.5; }
      else if (role === 'metalDark') { m.color.setHex(def.metalDark); m.metalness = 1; m.roughness = 0.36; }
      else if (role === 'cloth') { m.color.setHex(def.cloth); m.metalness = 0; m.roughness = 0.85; }
      else if (role === 'clothDark') { m.color.setHex(def.clothDark); m.metalness = 0; m.roughness = 0.9; }
      else if (role === 'leather') { m.color.setHex(def.leather); m.metalness = 0.04; m.roughness = 0.7; }
      else if (role === 'skin') { m.color.setHex(0xe9b98d); m.metalness = 0; m.roughness = 0.6; }
      else if (role === 'hair') { m.color.setHex(0x241a12); m.metalness = 0; m.roughness = 0.7; }
      else if (role === 'eye') { m.color.setHex(0x0d0d12); m.metalness = 0.2; m.roughness = 0.25; }
      m.needsUpdate = true;
      o.material = mat(def, role);
      // the v115 helm ships its own vertex colours, which fight the class colour
      // and turn the gold a dull blue-grey: drop them on the helm only, after the
      // class material is in place or the flag lands on the discarded material
      if (/HeroHelm/.test(o.name) && o.material) {
        o.material.vertexColors = false;
        o.material.needsUpdate = true;
      }
    });
  }

  // The helm and sword the build already ships, re-tinted to the class.
  function retintGear(model, def) {
    var head = model.getObjectByName('Head');
    if (head) {
      head.children.forEach(function (c) {
        if (c.isMesh || c.isBone) return;
        c.name = c.name || 'art.helm';
        c.traverse(function (o) {
          if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.material.color) return;
          var hex = o.material.color.getHex();
          // metalness 1 on the shipped helm mirrors a bright environment and the
          // helmet's own crest piece renders white; keep the class colour instead
          if (hex === 0x2a2f33) { o.material.color.setHex(def.metalDark); o.material.metalness = 0.2; o.material.roughness = 0.6; }
          else {
            // a bright gold under the brazier light clips to pure white on the dome;
            // scale it down so the dome reads as a lit highlight instead of a hole
            var hc = new K.Color(def.metal);
            hc.r *= 0.42; hc.g *= 0.40; hc.b *= 0.28;
            o.material.color.copy(hc);
            o.material.metalness = 0.12; o.material.roughness = 0.7;
          }
          o.material.envMapIntensity = 0.15;
          o.material.map = null;
          o.material.needsUpdate = true;
        });
      });
    }
    var sword = model.getObjectByName('sword');
    if (sword) {
      sword.traverse(function (o) {
        if (!o.isMesh || !o.material || Array.isArray(o.material) || !o.material.color) return;
        var hex = o.material.color.getHex();
        if (hex === 0x53331f) { o.material.color.setHex(def.leather); o.material.metalness = 0.1; o.material.roughness = 0.8; }
        else { o.material.color.setHex(def.trim); o.material.metalness = 1; o.material.roughness = 0.18; }
        o.material.map = null;
        o.material.needsUpdate = true;
      });
    }
  }

  // ---------------------------------------------------------- cavity bake
  // No textures exist on this model, so form has to come from the mesh itself:
  // measure how sharply a vertex's normal disagrees with its neighbours and
  // darken the creases. Flat plates stay clean, recesses and seams gain shadow.
  function bakeCavity(geo, strength) {
    var pos = geo.attributes.position, nor = geo.attributes.normal, idx = geo.index;
    if (!pos || !nor || !idx || !pos.count) return false;
    var n = pos.count, sum = new Float32Array(n), cnt = new Uint16Array(n);
    for (var i = 0; i < idx.count; i += 3) {
      var a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      var pairs = [[a, b], [b, c], [c, a]];
      for (var k = 0; k < 3; k++) {
        var p0 = pairs[k][0], p1 = pairs[k][1];
        var d = nor.getX(p0) * nor.getX(p1) + nor.getY(p0) * nor.getY(p1) + nor.getZ(p0) * nor.getZ(p1);
        sum[p0] += d; cnt[p0]++;
        sum[p1] += d; cnt[p1]++;
      }
    }
    var col = new Float32Array(n * 3);
    for (var v = 0; v < n; v++) {
      var d2 = cnt[v] ? sum[v] / cnt[v] : 1;
      var t = Math.min(1, Math.max(0, (1 - d2) * 2.4));
      var shade = 1 - strength * t;
      col[v * 3] = shade; col[v * 3 + 1] = shade; col[v * 3 + 2] = shade;
    }
    var Attr = nor.constructor;
    geo.setAttribute('color', new Attr(col, 3));
    return true;
  }

  function cavityMaterial(base) {
    var m = base.clone();
    m.vertexColors = true;
    m.needsUpdate = true;
    return m;
  }

  // The build ships three small JPEGs: a hair card atlas, a brown eye and the
  // body atlas, whose top-left corner is a painted face. Use them where they
  // carry detail the class colours cannot, and keep the class colours elsewhere.
  function texturedMat(map) {
    var m = blankMat(true);   // skin, hair and eyes stay smooth: banding ruins a face
    if (map) { m.map = map; m.color.setHex(0xffffff); }
    m.needsUpdate = true;
    return m;
  }

  function restoreTextures(model) {
    var T = THREE_();
    // the shipped hair-card mesh carries the white/grey hair atlas and reads as a
    // white plume over the helmet until it is tinted; it is not one of my props
    model.traverse(function (o) {
      if (!o.isMesh || !o.material) return;
      var mm = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!mm || !/Hair/i.test(mm.name || '')) return;
      var hm = texturedMat(mm.map || o.userData.origMap);
      hm.color.setHex(0x3a2a1c);
      o.material = hm;
    });
    model.traverse(function (o) {
      if (!o.isMesh) return;
      if (/^Face$/.test(o.name) || /Hair/i.test(o.name) || /Eyebrow/.test(o.name)) {
        var hm = texturedMat(o.material && o.material.map ? o.material.map : null);
        hm.color.setHex(0x4a3323);
        o.material = hm;
      }
    });
    model.traverse(function (o) {
      if (o.isMesh && o.name === 'Eyes' && o.userData.origMap) o.material = texturedMat(o.userData.origMap);
    });

    // Split the head off the body mesh with geometry groups instead of cloning the
    // SkinnedMesh: a plain .clone() of a skinned mesh can end up without a skeleton,
    // and a skinned mesh with no skeleton throws inside the render traverse.
    var body = null;
    model.traverse(function (o) { if (o.isMesh && o.name === 'SuperHero_Male') body = o; });
    if (!body) return;
    if (body.userData.splitDone) return;
    var g = body.geometry, idx = g.index;
    if (!idx || !g.attributes || !g.attributes.position) return;
    try {
      var pos = g.attributes.position, head = [], rest = [], first = [];
      var hMin = 1e9, hMax = -1e9;
      for (var i = 0; i < idx.count; i += 3) {
        var a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
        var y = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
        if (y > 1.50) {
          head.push(a, b, c);
          if (y < hMin) hMin = y;
          if (y > hMax) hMax = y;
        } else rest.push(a, b, c);
      }
      if (!head.length || !rest.length) return;
      // a dark band across the eyes: triangles inside a slice of the head's own
      // height whose normal points forward. Front-facing only, or the band wraps
      // around the skull and reads as a blindfold.
      var hh = hMax - hMin;
      var lo = hMin + hh * 0.36, hi = hMin + hh * 0.50;
      var band = [], skull = [];
      for (var j = 0; j < head.length; j += 3) {
        var p0 = head[j], p1 = head[j + 1], p2 = head[j + 2];
        var cy = (pos.getY(p0) + pos.getY(p1) + pos.getY(p2)) / 3;
        var ux = pos.getX(p1) - pos.getX(p0), uy = pos.getY(p1) - pos.getY(p0), uz = pos.getZ(p1) - pos.getZ(p0);
        var vx = pos.getX(p2) - pos.getX(p0), vy = pos.getY(p2) - pos.getY(p0), vz = pos.getZ(p2) - pos.getZ(p0);
        var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        var nl = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
        var front = (nz / nl) > 0.25;
        if (cy >= lo && cy <= hi && front) band.push(p0, p1, p2);
        else skull.push(p0, p1, p2);
      }
      if (band) darkenTris(body, band, 0.10);
      body.userData.splitDone = true;
    } catch (e) {
      warnOnce('head split', e);
    }
  }

  // The gold dome is the entire head at gameplay distance: the skin head sits inside
  // it, so a band cut into the head mesh never shows. Cut the band into the dome's
  // own triangles, centred on the eye meshes, front-facing only.
  function cutHelmBand(model) {
    var head = model.getObjectByName('Head');
    if (!head) return null;
    model.updateMatrixWorld(true);
    var meshes = [];
    head.traverse(function (o) {
      if (!o.isMesh || !o.geometry || !o.geometry.index || Array.isArray(o.material)) return;
      if (/crest/i.test(o.name)) return;
      var p = o.parent, guard = 0;
      while (p && guard++ < 4) { if (p.name === 'art.crest') return; p = p.parent; }
      meshes.push(o);
    });
    if (!meshes.length) return null;
    var V3 = head.position.constructor;
    function wbox(o) {
      var g = o.geometry, pos = g.attributes.position, m = o.matrixWorld, t = new V3();
      var b = { x0: 1e9, y0: 1e9, z0: 1e9, x1: -1e9, y1: -1e9, z1: -1e9 };
      for (var i = 0; i < pos.count; i++) {
        t.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(m);
        if (t.x < b.x0) b.x0 = t.x; if (t.x > b.x1) b.x1 = t.x;
        if (t.y < b.y0) b.y0 = t.y; if (t.y > b.y1) b.y1 = t.y;
        if (t.z < b.z0) b.z0 = t.z; if (t.z > b.z1) b.z1 = t.z;
      }
      return b;
    }
    var dome = null, domeBox = null;
    for (var i = 0; i < meshes.length; i++) {
      var o = meshes[i], b = wbox(o);
      var tris = o.geometry.index.count / 3;
      if (tris < 150) continue;
      if (b.y1 < 1.70) continue;                       // the dome reaches the crown
      if (b.y1 - b.y0 < 0.15) continue;
      if (!dome || b.y1 > domeBox.y1) { dome = o; domeBox = b; }
    }
    if (!dome) return null;
    var geo = dome.geometry;
    var pos = geo.attributes.position, idx = geo.index, m = dome.matrixWorld;
    // which way the face points, read off the shipped eye meshes
    // the eye meshes carry their position in the vertices, not in their transform,
    // so read their world bounding box rather than their object origin
    var fwd = null, eyeY = domeBox.y0 + (domeBox.y1 - domeBox.y0) * 0.55;
    var eyeC = null, eyeR = 0.014;
    var eyes = model.getObjectByName('Eyes');
    if (eyes && eyes.geometry && eyes.geometry.attributes && eyes.geometry.attributes.position) {
      var eb = wbox(eyes);
      var cx = (domeBox.x0 + domeBox.x1) / 2, cz = (domeBox.z0 + domeBox.z1) / 2;
      var ex = (eb.x0 + eb.x1) / 2, ez = (eb.z0 + eb.z1) / 2;
      var dx = ex - cx, dz = ez - cz, dl = Math.sqrt(dx * dx + dz * dz) || 1;
      fwd = [dx / dl, dz / dl];
      eyeY = (eb.y0 + eb.y1) / 2;
      // the shipped eye pair: two small islands inside the visor that stay light,
      // so the dark slit reads as eyes rather than as a chin strap
      var halfW = (eb.x1 - eb.x0) / 2;
      eyeC = [[ex - halfW * 0.5, eyeY], [ex + halfW * 0.5, eyeY]];
      eyeR = Math.max(0.012, halfW * 0.45);
    }
    if (!fwd) fwd = [0, -1];
    var dh = domeBox.y1 - domeBox.y0;
    var bh = dh * 0.26;
    // lift the slit so it covers the brow line, not the jaw
    var bc = eyeY + bh * 0.22;
    var lo = bc - bh * 0.5, hi = bc + bh * 0.5;
    var cx2 = (domeBox.x0 + domeBox.x1) / 2, cz2 = (domeBox.z0 + domeBox.z1) / 2;
    var rest = [], band = [], t = new V3(), u = new V3(), v = new V3(), n = new V3();
    for (var j = 0; j < idx.count; j += 3) {
      var a = idx.getX(j), b2 = idx.getX(j + 1), c = idx.getX(j + 2);
      t.set(pos.getX(a), pos.getY(a), pos.getZ(a)).applyMatrix4(m);
      u.set(pos.getX(b2), pos.getY(b2), pos.getZ(b2)).applyMatrix4(m);
      v.set(pos.getX(c), pos.getY(c), pos.getZ(c)).applyMatrix4(m);
      var cy = (t.y + u.y + v.y) / 3;
      var hx = (t.x + u.x + v.x) / 3 - cx2, hz = (t.z + u.z + v.z) / 3 - cz2;
      var hl = Math.sqrt(hx * hx + hz * hz) || 1;
      var front = (hx / hl) * fwd[0] + (hz / hl) * fwd[1];
      var inEye = false;
      if (eyeC) {
        var pcx = (t.x + u.x + v.x) / 3;
        for (var e = 0; e < 2; e++) {
          var ddx = pcx - eyeC[e][0], ddy = cy - eyeC[e][1];
          if (ddx * ddx + ddy * ddy < eyeR * eyeR) { inEye = true; break; }
        }
      }
      if (!inEye && cy >= lo && cy <= hi && front > 0.30) band.push(a, b2, c);
      else rest.push(a, b2, c);
    }
    if (band.length < 6) return 'too small';
    darkenTris(dome, band, 0.03);
    // two pale eye lights sitting on the dome surface inside the slit
    if (eyeC && domeBox) {
      var f3 = [fwd[0], 0, fwd[1]];
      var dcx = (domeBox.x0 + domeBox.x1) / 2, dcz = (domeBox.z0 + domeBox.z1) / 2;
      var surf = -1e9, tp = new V3();
      for (var vi = 0; vi < pos.count; vi++) {
        tp.set(pos.getX(vi), pos.getY(vi), pos.getZ(vi)).applyMatrix4(m);
        if (Math.abs(tp.y - eyeY) > 0.025) continue;
        var dd = (tp.x - dcx) * f3[0] + (tp.z - dcz) * f3[2];
        if (dd > surf) surf = dd;
      }
      if (surf > -1e8) {
        var paleMat = blankMat(true);
        paleMat.color.setHex(0xefe4c8);
        paleMat.metalness = 0; paleMat.roughness = 0.5;
        for (var q = 0; q < 2; q++) {
          var px = eyeC[q][0] + f3[0] * (surf - 0.004);
          var pz = dcz + f3[2] * (surf - 0.004);
          var wp = new V3(px, eyeC[q][1] + 0.009, pz);
          var lp = dome.worldToLocal(wp.clone());
          var eyeMesh = part(sph(0.012, 8), paleMat);
          eyeMesh.scale.set(1, 0.55, 0.42);
          eyeMesh.position.copy(lp);
          eyeMesh.userData.artEye = true;
          dome.add(eyeMesh);
        }
      }
    }
    geo.userData.helmBand = true;
    return band.length / 3;
  }

  // v115 hero: the helm is a root-parented group built to the rig, and it already
  // carries its own dark visor plate. Keep that plate near-black and give it two
  // pale eye lights, which is what makes a helmet read as inhabited at 390 px.
  function dressHelm(model) {
    var helm = model.getObjectByName('HeroHelm');
    if (!helm) return null;
    model.updateMatrixWorld(true);
    var visor = null;
    helm.traverse(function (o) { if (o.isMesh && /Visor/i.test(o.name)) visor = o; });
    if (!visor || !visor.geometry) return null;
    if (visor.userData.eyesDone) return 'already';
    var V3 = helm.position.constructor;
    if (!visor.geometry.boundingBox) visor.geometry.computeBoundingBox();
    var wb = visor.geometry.boundingBox.clone().applyMatrix4(visor.matrixWorld);
    var hb2 = { x0: 9, x1: -9, z0: 9, z1: -9 };
    helm.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      var b2 = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (b2.min.x < hb2.x0) hb2.x0 = b2.min.x; if (b2.max.x > hb2.x1) hb2.x1 = b2.max.x;
      if (b2.min.z < hb2.z0) hb2.z0 = b2.min.z; if (b2.max.z > hb2.z1) hb2.z1 = b2.max.z;
    });
    var vcx = (wb.min.x + wb.max.x) / 2, vcz = (wb.min.z + wb.max.z) / 2;
    var hcx = (hb2.x0 + hb2.x1) / 2, hcz = (hb2.z0 + hb2.z1) / 2;
    var fx = vcx - hcx, fz = vcz - hcz, fl = Math.sqrt(fx * fx + fz * fz) || 1;
    fx /= fl; fz /= fl;
    if (visor.material && visor.material.color) {
      visor.material.color.setHex(0x0f1114);
      visor.material.metalness = 0.1; visor.material.roughness = 0.85;
      visor.material.needsUpdate = true;
    }
    var w = wb.max.x - wb.min.x, h = wb.max.y - wb.min.y;
    var eyeR = Math.max(0.012, Math.min(w * 0.10, h * 0.42));
    var paleMat = blankMat(true);
    paleMat.color.setHex(0xefe4c8);
    paleMat.metalness = 0; paleMat.roughness = 0.5;
    var ey = (wb.min.y + wb.max.y) / 2;
    var frontZ = fz < 0 ? wb.min.z : wb.max.z;
    for (var q = 0; q < 2; q++) {
      var ex = vcx + (q ? 1 : -1) * w * 0.22;
      var wp = new V3(ex + fx * 0.008, ey, frontZ + fz * 0.008);
      var lp = visor.worldToLocal(wp.clone());
      var eye = part(sph(eyeR, 8), paleMat);
      eye.scale.set(1, 0.6, 0.45);
      eye.position.copy(lp);
      eye.userData.artEye = true;
      visor.add(eye);
    }
    visor.userData.eyesDone = true;
    return 'eyes ' + (visor.name || 'visor');
  }

  // The rig hides Face under the helm but the body mesh keeps its head, so the
  // helm's face opening shows a purple skull. Darken the body above the helm's
  // lower rim so the opening reads as shadow behind the visor.
  function shadowHead(model) {
    var helm = model.getObjectByName('HeroHelm');
    var body = model.getObjectByName('Warrior_Body');
    if (!helm || !body || !body.geometry) return null;
    if (body.userData.headShaded) return 'already';
    model.updateMatrixWorld(true);
    var lowY = 9, hbx0 = 9, hbx1 = -9, hbz0 = 9, hbz1 = -9;
    helm.traverse(function (o) {
      if (!o.isMesh || !o.geometry) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      var b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
      if (b.min.y < lowY) lowY = b.min.y;
      if (b.min.x < hbx0) hbx0 = b.min.x; if (b.max.x > hbx1) hbx1 = b.max.x;
      if (b.min.z < hbz0) hbz0 = b.min.z; if (b.max.z > hbz1) hbz1 = b.max.z;
    });
    var g = body.geometry, pos = g.attributes.position, idx = g.index, m = body.matrixWorld;
    var V3 = helm.position.constructor, t = new V3(), u = new V3(), v = new V3();
    // only the face opening, never the back of the skull: the body's head runs
    // 0.36 back against a helm that stops at 0.18, so its back is visible from
    // behind, and darkening it there reads as a hole in the helm
    var visor = null;
    helm.traverse(function (o) { if (o.isMesh && /Visor/i.test(o.name)) visor = o; });
    var fwd = [0, -1];
    if (visor && visor.geometry) {
      if (!visor.geometry.boundingBox) visor.geometry.computeBoundingBox();
      var vb = visor.geometry.boundingBox.clone().applyMatrix4(visor.matrixWorld);
      var dx = (vb.min.x + vb.max.x) / 2 - (hbx0 + hbx1) / 2;
      var dz = (vb.min.z + vb.max.z) / 2 - (hbz0 + hbz1) / 2;
      var dl = Math.sqrt(dx * dx + dz * dz) || 1;
      fwd = [dx / dl, dz / dl];
    }
    var cut = lowY + 0.03, tris = [];
    var total = idx ? idx.count : pos.count;   // the body ships non-indexed
    for (var j = 0; j < total; j += 3) {
      var a = idx ? idx.getX(j) : j, b2 = idx ? idx.getX(j + 1) : j + 1, c = idx ? idx.getX(j + 2) : j + 2;
      t.set(pos.getX(a), pos.getY(a), pos.getZ(a)).applyMatrix4(m);
      u.set(pos.getX(b2), pos.getY(b2), pos.getZ(b2)).applyMatrix4(m);
      v.set(pos.getX(c), pos.getY(c), pos.getZ(c)).applyMatrix4(m);
      if ((t.y + u.y + v.y) / 3 <= cut) continue;
      var mx = (t.x + u.x + v.x) / 3 - (hbx0 + hbx1) / 2, mz = (t.z + u.z + v.z) / 3 - (hbz0 + hbz1) / 2;
      var ml = Math.sqrt(mx * mx + mz * mz) || 1;
      if ((mx / ml) * fwd[0] + (mz / ml) * fwd[1] > 0.15) tris.push(a, b2, c);
    }
    if (!tris.length) return 'none';
    // a coif tone, not black: near-black read as a hole punched in the helm
    darkenTris(body, tris, 0.16);
    body.userData.headShaded = true;
    return tris.length / 3;
  }

  // Darken a run of triangles by writing vertex colours. No extra material and no
  // index surgery: a group whose material goes missing simply drops its triangles,
  // which punches a hole in the mesh instead of shading it.
  function darkenTris(mesh, tris, factor) {
    var geo = mesh.geometry, pos = geo.attributes.position;
    var col = geo.attributes.color;
    if (!col) {
      var n = pos.count, arr = new Float32Array(n * 3);
      for (var i = 0; i < arr.length; i++) arr[i] = 1;
      col = new (geo.attributes.normal.constructor)(arr, 3);
      geo.setAttribute('color', col);
    }
    for (var j = 0; j < tris.length; j++) {
      var v = tris[j];
      col.setXYZ(v, factor, factor, factor);   // absolute, so a second pass is a no-op
    }
    col.needsUpdate = true;
    var m = mesh.material;
    if (m && !Array.isArray(m) && !m.vertexColors) { m.vertexColors = true; m.needsUpdate = true; }
    return tris.length / 3;
  }

  // -------------------------------------------------------------- dressing
  function undress(model) {
    var mine = model.userData.artProps || [];
    mine.forEach(function (o) { if (o.parent) o.parent.remove(o); });
    model.userData.artProps = [];
  }

  // Snapshot enough of the hero's dress to put it back if a pass throws half-way.
  // Materials are mutated in place, so a failure would otherwise leave him in a
  // tunic with no plate and no cape until the page reloads.
  function snapshotHero(model) {
    var snap = { mats: [], props: [] };
    (model.userData.artProps || []).forEach(function (o) { snap.props.push([o, o.parent]); });
    model.traverse(function (o) {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      var m = o.material;
      snap.mats.push([m, m.color ? m.color.getHex() : null, m.metalness, m.roughness, m.map || null, m.envMapIntensity, !!m.vertexColors]);
    });
    return snap;
  }

  function restoreHero(model, snap) {
    snap.mats.forEach(function (r) {
      var m = r[0];
      if (r[1] !== null && m.color) m.color.setHex(r[1]);
      if (r[2] !== undefined) m.metalness = r[2];
      if (r[3] !== undefined) m.roughness = r[3];
      m.map = r[4];
      if (r[5] !== undefined) m.envMapIntensity = r[5];
      m.vertexColors = r[6];
      m.needsUpdate = true;
    });
    var keep = snap.props.map(function (p) { return p[0]; });
    (model.userData.artProps || []).forEach(function (o) { if (keep.indexOf(o) < 0 && o.parent) o.parent.remove(o); });
    snap.props.forEach(function (p) { if (!p[0].parent && p[1]) p[1].add(p[0]); });
    model.userData.artProps = keep;
  }

  function dressHero(classKey) {
    var model = hero && hero.model;
    var snap = model ? snapshotHero(model) : null;
    try { return dressHeroPass(classKey); }
    catch (e) {
      if (model && snap) { try { restoreHero(model, snap); } catch (e2) { warnOnce('hero restore', e2); } }
      throw e;
    }
  }

  function dressHeroPass(classKey) {
    var def = CLASSES[classKey] || CLASSES.gold;
    var model = hero.model;
    MODEL = model;
    MATS = {};
    undress(model);
    dressBody(model, def);
    retintGear(model, def);
    if (def.cavity) {
      try {
        var done = 0;
        model.traverse(function (o) {
          if (!o.isMesh || !o.geometry || Array.isArray(o.material)) return;
          if (/sword/i.test(o.name)) return;
          if (/HeroHelm/i.test(o.name)) return;   // the helm is flat-shaded: a cavity bake writes a black patch on it
          if (o.geometry.attributes && o.geometry.attributes.color) return;   // already baked by the lead
          if (bakeCavity(o.geometry, def.cavity)) { o.material = cavityMaterial(o.material); done++; }
        });
        if (window.console) console.log('art: cavity baked on ' + done + ' meshes');
      } catch (e) { warnOnce('cavity', e); }
    }
    try { restoreTextures(model); } catch (e) { if (window.console) console.warn('art: texture restore skipped', e); }
    try { var sh = shadowHead(model); if (window.console) console.log('art: head shadow ' + sh); } catch (e) { warnOnce('head shadow', e); }
    // The rebuilt knight carries its own helm, gorget and arm plates in the GLB.
    // Building the old kit on top of it is what put a gold blob on his shoulders.
    var v2 = !!(model.getObjectByName('Knight_Gold_Helm_Cap') || model.getObjectByName('Knight_Steel_Cuirass'));
    if (!v2) {
      try {
        var dh = dressHelm(model);
        if (window.console) console.log('art: helm ' + dh);
      } catch (e) { warnOnce('helm eyes', e); }
      try {
        var hb = cutHelmBand(model);
        if (window.console) console.log('art: helm band ' + (typeof hb === 'number' ? hb + ' tris' : hb));
      } catch (e) { warnOnce('helm band', e); }
    }

    var kit = propKit(def, model);
    kit.userData.artProp = true;
    var handR = model.getObjectByName('hand_r');
    var handL = model.getObjectByName('hand_l');
    var spine = model.getObjectByName('spine_03');
    var head = model.getObjectByName('Head');

    if (!v2 && def.weapon !== 'bow' && def.weapon !== 'staff') {
      ['upperarm_l', 'upperarm_r'].forEach(function (bn) {
        var b = model.getObjectByName(bn);
        if (!b) return;
        var bp = boneModelPos(b);
        var sl = new K.Group();
        var sleeve = part(cyl(0.052, 0.066, 0.32, 10), mat(def, 'cloth'));
        sl.add(sleeve);
        var elbow = part(torus(0.066, 0.012), mat(def, 'metalDark'));
        elbow.position.y = -0.15; elbow.rotation.x = Math.PI / 2; sl.add(elbow);
        var cuff = part(torus(0.062, 0.012), mat(def, 'trim'));
        cuff.position.y = -0.165; cuff.rotation.x = Math.PI / 2; sl.add(cuff);
        mount(b, sl, [bp.x, bp.y - 0.01, bp.z], [0, 0, 0]);
      });
      ['lowerarm_l', 'lowerarm_r'].forEach(function (bn) {
        var b = model.getObjectByName(bn);
        if (!b) return;
        var bp = boneModelPos(b);
        var vb = new K.Group();
        vb.add(part(cyl(0.046, 0.054, 0.19, 10), mat(def, 'cloth')));
        var band = part(torus(0.055, 0.011), mat(def, 'metalDark'));
        band.position.y = -0.06; band.rotation.x = Math.PI / 2; vb.add(band);
        mount(b, vb, [bp.x, bp.y - 0.02, bp.z], [0, 0, 0]);
      });
    }
    var hiddenSword = model.getObjectByName('sword');
    if (hiddenSword) hiddenSword.visible = false;
    var hooded = def.headgear === 'hood';
    model.traverse(function (o) {
      if (o.isMesh && /Hood/.test(o.name)) o.visible = hooded;
      // the base mesh belt is a segmented coil that reads as a rope on a ranger
      if (o.isMesh && /Belts/.test(o.name)) o.visible = false;
    });
    if (head) {
      var helm = head.children.filter(function (c) { return !c.isMesh && !c.isBone; })[0];
      if (helm) helm.visible = !hooded;
    }

    var rp = boneModelPos(handR), lp = boneModelPos(handL), sp = boneModelPos(spine), hp = boneModelPos(head);
    var forearm = model.getObjectByName('lowerarm_l');
    var fa = forearm ? boneModelPos(forearm) : lp;
    var outX = (lp.x - rp.x) >= 0 ? 1 : -1;
    if (handR) mount(handR, kit.userData.weapon, [rp.x, rp.y + 0.02, rp.z - 0.05], [-0.30, 0, -0.22]);
    if (forearm) mount(forearm, kit.userData.offhand, [fa.x + outX * 0.22, fa.y + 0.16, fa.z + 0.38], [0.9, 2.08 + outX * 0.26, 0]);
    else if (handL) mount(handL, kit.userData.offhand, [lp.x - 0.02, lp.y - 0.02, lp.z - 0.10], [-0.06, 0.30, 0]);
    if (spine) mount(spine, kit.userData.back, [sp.x, sp.y + 0.19, sp.z - 0.23], [-0.16, 0, 0]);
    if (!v2 && head && !model.getObjectByName('HeroHelm')) mount(head, kit.userData.head, [hp.x, hp.y + 0.12, hp.z + 0.01], [0, 0, 0]);
    return def;
  }

  // ---------------------------------------------------------------- enemies
  var ENEMIES = {
    ghoul: { gem: 0x8dff7a, cloth: 0x2c3326, clothDark: 0x1b2018, metal: 0x3a4038, metalDark: 0x22271f, leather: 0x33291d, trim: 0x6f7a63, cape: 0x2a3324, weapon: 'claws' },
    brute: { gem: 0xff7a3c, cloth: 0x3a2a22, clothDark: 0x241a14, metal: 0x4a4038, metalDark: 0x2b241f, leather: 0x3a2b1d, trim: 0x8a7458, cape: 0x3a2a22, weapon: 'club' },
    wraith: { gem: 0x66d8ff, cloth: 0x1a2230, clothDark: 0x0f1520, metal: 0x2b3444, metalDark: 0x1a2029, leather: 0x1d2530, trim: 0x5d7f96, cape: 0x1a2230, weapon: 'none' },
    // the boss: cold iron with ember trim, so he is the only thing in the run
    // that is neither the player's gold nor a creature's earth tone
    warden: { gem: 0xff3a1e, cloth: 0x1c1b22, clothDark: 0x111014, metal: 0x35383f, metalDark: 0x191b20, leather: 0x241a14, trim: 0xb4471f, cape: 0x161318, bone: 0xd9cfb2, weapon: 'greatsword' }
  };

  // First bone that exists, by any of its names: the hero and the enemy models
  // in this build do not share a skeleton naming scheme.
  function boneOf(model, names) {
    for (var i = 0; i < names.length; i++) {
      var b = model.getObjectByName(names[i]);
      if (b) return b;
    }
    return null;
  }

  function shapeEnemy(enemy, variantKey, index) {
    var def = ENEMIES[variantKey] || ENEMIES.ghoul;
    var model = enemy && enemy.model;
    if (!model || !model.isObject3D) return null;
    MODEL = model;
    MATS = {};
    undress(model);
    dressBody(model, def);

    // The enemy rig does not share the hero's bone names. It has Torso, Hips,
    // FistL/FistR and no hand_r, hand_l, spine_02 or pelvis, so every lookup
    // here used to come back null and every enemy prop (claws, clubs, robes,
    // pauldrons, the boss's whole kit) silently failed to mount.
    var head = boneOf(model, ['Head', 'head']);
    var handR = boneOf(model, ['hand_r', 'FistR', 'Fist1R']);
    var handL = boneOf(model, ['hand_l', 'FistL', 'Fist1L']);
    var spine = boneOf(model, ['spine_03', 'spine_02', 'Torso', 'Abdomen']);
    var pelvis = boneOf(model, ['pelvis', 'Hips']);

    // helmet and sword off: no player silhouette on an enemy.
    if (head) {
      head.children.forEach(function (c) {
        if (c.isMesh || c.isBone) return;
        c.visible = false;
      });
    }
    // the mesh is 'Warrior_Sword', not 'sword': an exact lookup missed it and
    // every enemy in the run has been wearing the player's blade
    model.traverse(function (o) { if (o.isMesh && /Sword/i.test(o.name)) o.visible = false; });
    // the player's helm is parented to the root and follows the Head bone, so it
    // is not a child of the head and survives the hide above: every enemy has
    // been wearing the hero's crown. Take it off.
    var playerHelm = model.getObjectByName('HeroHelm');
    if (playerHelm) playerHelm.visible = false;

    var G = new K.Group();
    G.userData.artProp = true;

    if (variantKey === 'ghoul') {
      // long arms, horns, claws
      ['upperarm_l', 'upperarm_r', 'lowerarm_l', 'lowerarm_r'].forEach(function (n) {
        var b = model.getObjectByName(n); if (b) b.scale.set(1, 1.22, 1);
      });
      var hp = boneModelPos(head);
      var hornG = new K.Group();
      [1, -1].forEach(function (s) {
        var h = part(cone(0.03, 0.19, 6), mat(def, 'bone'));
        h.position.set(s * 0.075, 0.03, 0.0); h.rotation.z = s * -0.95; h.rotation.x = 0.1;
        hornG.add(h);
      });
      var eyeGlow = part(sph(0.024, 8), mat(def, 'evilGem'));
      eyeGlow.position.set(0.042, 0.0, 0.062); hornG.add(eyeGlow);
      var eyeGlow2 = eyeGlow.clone(); eyeGlow2.position.x = -0.042; hornG.add(eyeGlow2);
      if (head) mount(head, hornG, [hp.x, hp.y + 0.055, hp.z], [0, 0, 0]);
      var rp = boneModelPos(handR), lp = boneModelPos(handL);
      [handR, handL].forEach(function (hb, k) {
        if (!hb) return;
        var p = k === 0 ? rp : lp;
        var c = part(cone(0.026, 0.2, 5), mat(def, 'bone'));
        mount(hb, c, [p.x, p.y - 0.03, p.z + 0.03], [Math.PI * 0.55, 0, 0]);
      });
      // Shoulder plates and bracers: a ghoul made of bare pale skin reads as an
      // unfinished mannequin next to the brute. Give it forged scrap armour.
      // one plate per shoulder and nothing else: every extra mesh here is a draw
      // call on a phone, and horns plus claws already carry this silhouette
      var gsh = new K.Group();
      [1, -1].forEach(function (s2) {
        var pl = part(sph(0.13, 9), mat(def, 'metalDark'));
        pl.position.set(s2 * 0.30, 0, 0); pl.scale.set(1.2, 0.8, 1.05); gsh.add(pl);
      });
      if (spine) mount(spine, gsh, [0, 1.42, 0], [0, 0, 0]);
      // no soldier's kit: hood, pauldrons, bracers, belt and knee guards off
      model.traverse(function (o) {
        if (!o.isMesh) return;
        if (/Pauldron|Bracer|Belts|KneePads/.test(o.name)) o.visible = false;
        if (/Boots/.test(o.name) && o.material) {
          o.material.color.setHex(0x24291f); o.material.metalness = 0; o.material.roughness = 0.95;
        }
      });
    } else if (variantKey === 'brute') {
      ['upperarm_l', 'upperarm_r'].forEach(function (n) {
        var b = model.getObjectByName(n); if (b) b.scale.set(1.35, 1.1, 1.35);
      });
      if (head) head.scale.setScalar(0.86);
      // a smooth dark sphere reads as a glossy ball; a flattened plate with a
      // rim and a spike reads as a pauldron, and the matte finish kills the
      // hard highlight that made it look like a ball bearing
      var sh = new K.Group();
      var plateMat = mat(def, 'metalDark').clone();
      plateMat.metalness = 0.25; plateMat.roughness = 0.72; plateMat.envMapIntensity = 0.25;
      [1, -1].forEach(function (s) {
        var p = part(sph(0.18, 12), plateMat);
        p.position.set(s * 0.34, 0.02, 0); p.scale.set(1.15, 0.52, 1.08); sh.add(p);
        var spike = part(cone(0.05, 0.19, 6), mat(def, 'metal'));
        spike.position.set(s * 0.36, 0.14, 0); spike.rotation.z = s * -0.35; sh.add(spike);
      });
      if (spine) mount(spine, sh, [0, 1.42, 0], [0, 0, 0]);
      var club = new K.Group();
      var handle = part(cyl(0.03, 0.035, 0.8, 8), mat(def, 'wood'));
      handle.position.y = 0.3; club.add(handle);
      var headc = part(box(0.19, 0.24, 0.19), mat(def, 'metalDark'));
      headc.position.y = 0.82; club.add(headc);
      // a studded head was six more draw calls for a silhouette the head size
      // already carries
      if (handR) mount(handR, club, [-0.6, 1.1, 0.14], [0.3, 0, 0.25]);
    } else if (variantKey === 'wraith') {
      // wraith: no legs, long tattered robe, floats
      ['thigh_l', 'thigh_r', 'calf_l', 'calf_r'].forEach(function (n) {
        var b = model.getObjectByName(n); if (b) b.scale.set(1, 0.001, 1);
      });
      model.traverse(function (o) {
        if (o.isMesh && /Legs|Boots|KneePads/.test(o.name)) o.visible = false;
      });
      var robe = part(cloth(0.46, 0.78, 1.05, 9, 0.1, 0.14), mat(def, 'void'));
      robe.position.y = 0.98;
      if (pelvis) mount(pelvis, robe, [0, 0.98, 0.02], [0, 0, 0]);
      var hood = new K.Group();
      [1, -1].forEach(function (s) {
        var e = part(sph(0.03, 8), mat(def, 'evilGem'));
        e.position.set(s * 0.045, 0.02, 0.07); hood.add(e);
      });
      if (head) mount(head, hood, [0, 1.62, 0.03], [0, 0, 0]);
      enemy.root.position.y += 0.16;
    } else if (variantKey === 'warden') {
      bossShape(model, def, enemy, head, spine, handR, G);
    }

    // darker, colder skin for all enemies
    model.traverse(function (o) {
      if (o.isMesh && o.material && /SuperHero_Male|Arms_Elf|Face/.test(o.name)) {
        o.material.color.setHex(variantKey === 'wraith' ? 0x4e5a68 : 0x565d47);
        o.material.metalness = 0; o.material.roughness = 0.75;
      }
    });

    if (G.children.length) { G.userData.artProp = true; model.add(G); }
    if (variantKey === 'ghoul') lean(model, -0.20);
    else if (variantKey === 'brute') lean(model, -0.12);
    else if (variantKey === 'warden') lean(model, -0.05);
    else lean(model, -0.04);
    return def;
  }

  // ------------------------------------------------------------- the boss
  // The boss is the same rig as every other enemy, so the silhouette has to do
  // all the work: a horned closed helm above the shoulder line, pauldrons wider
  // than his body, a cape to the floor, and a greatsword standing over his head.
  // Nothing here touches the rig's scale or his hit capsule: those are the lead's.
  function bossShape(model, def, enemy, head, spine, handR, G) {
    var hp = boneModelPos(head);
    var sp = boneModelPos(spine);
    var rp = boneModelPos(handR);

    // no bare face: at boss size the empty face socket reads as a hole
    model.traverse(function (o) { if (o.isMesh && /^Face$/.test(o.name)) o.visible = false; });

    // Every material on this model carries the body's red texture map, so a
    // clone of it stays red however dark its colour is. The boss's own iron has
    // to drop the map to read as iron.
    function bossMat(src, hex, metal, rough) {
      var m2 = mat(def, src).clone();
      m2.map = null;
      m2.color.setHex(hex);
      m2.metalness = metal;
      m2.roughness = rough;
      m2.emissive = new K.Color(0x000000);
      m2.emissiveIntensity = 0;
      m2.vertexColors = false;
      m2.envMapIntensity = 0.45;
      return m2;
    }
    var iron = bossMat('metalDark', 0x363c45, 0.45, 0.5);
    var steel = bossMat('metal', 0x6a727c, 0.6, 0.3);
    var ember = mat(def, 'gem').clone();
    ember.map = null;
    ember.emissive = new K.Color(0xff2a10);
    ember.emissiveIntensity = 2.6;
    ember.color.setHex(0xff6a2a);
    var emberDim = mat(def, 'trim').clone();
    emberDim.map = null;
    emberDim.emissive = new K.Color(0x8c2a08);
    emberDim.emissiveIntensity = 1.1;

    // ---- closed helm: dome, brow, burning slits, crest, two horns
    var helm = new K.Group();
    var dome = part(sph(0.195, 14), iron);
    dome.scale.set(1.06, 1.08, 1.06); helm.add(dome);
    var brow = part(box(0.32, 0.06, 0.24), steel);
    brow.position.set(0, 0.075, 0.045); helm.add(brow);
    // The face has to read from four metres in the doorway, where a 3 cm slit is
    // three pixels. So the eyes sit inside a dark visor band and are big enough
    // and bright enough to be eyes rather than marks.
    // matte, near-black and not metal: a polished band picks up the camera-side
    // key light and turns into a pale panel, which is exactly what happened on
    // the built page in v148
    var visorMat = bossMat('metalDark', 0x0a0b0e, 0.05, 0.94);
    visorMat.envMapIntensity = 0.08;
    var visor = part(box(0.34, 0.105, 0.07), visorMat);
    visor.position.set(0, 0.005, 0.135); helm.add(visor);
    var eyeGlow = ember.clone();
    // orange-hot, not white: a pale emissive clips to cream in tone mapping and
    // the slits then read as two paper strips instead of embers
    eyeGlow.emissive = new K.Color(0xff1204);
    eyeGlow.emissiveIntensity = 1.2;
    eyeGlow.color.setHex(0xff3c10);
    [1, -1].forEach(function (s) {
      // proud of the band by 2 cm: buried inside it, the eyes read as dark marks
      // instead of light, which is what the built page showed
      var slit = part(box(0.11, 0.05, 0.035), eyeGlow);
      slit.position.set(s * 0.078, 0.008, 0.196); slit.rotation.z = s * -0.12; helm.add(slit);
    });
    // a jaw plate under the visor so the head is not one smooth dome
    var jaw = part(box(0.26, 0.09, 0.08), iron);
    jaw.position.set(0, -0.085, 0.115); helm.add(jaw);
    var crest = part(box(0.028, 0.30, 0.26), iron);
    crest.position.set(0, 0.24, -0.02); helm.add(crest);
    var crestTip = part(cone(0.032, 0.18, 4), steel);
    crestTip.position.set(0, 0.44, -0.02); helm.add(crestTip);
    // iron horns, not bone: four pale spikes plus the crest read as a gold crown
    // in the torchlight, which is the wrong story for this thing
    [1, -1].forEach(function (s) {
      var h1 = part(cone(0.062, 0.40, 7), steel);
      h1.position.set(s * 0.145, 0.19, 0); h1.rotation.z = s * -0.8; h1.rotation.x = -0.12; helm.add(h1);
    });
    // the hero's own helm is 0.64 tall on this rig: at boss size a 1:1 copy
    // leaves the body's skull poking out around it
    helm.scale.setScalar(1.35);
    if (head) mount(head, helm, [hp.x, hp.y + 0.02, hp.z], [0, 0, 0]);

    // ---- shoulder line: two layered plates a side, each with three spikes
    var pauld = new K.Group();
    [1, -1].forEach(function (s) {
      var p1 = part(sph(0.14, 12), iron);
      p1.position.set(s * 0.29, 0.02, 0); p1.scale.set(1.15, 0.55, 1.15); pauld.add(p1);
      var lip = part(torus(0.145, 0.02), emberDim);
      lip.position.set(s * 0.30, -0.07, 0); lip.rotation.x = Math.PI / 2; lip.scale.set(1.2, 1, 1.1); pauld.add(lip);
      [0, 1, 2].forEach(function (k) {
        var sp1 = part(cone(0.03, 0.15 - k * 0.02, 6), steel);
        sp1.position.set(s * (0.30 + k * 0.08), 0.11 - k * 0.012, -0.05 + k * 0.05);
        sp1.rotation.z = s * (-0.55 - k * 0.12); pauld.add(sp1);
      });
    });
    if (spine) mount(spine, pauld, [0, 1.44, 0], [0, 0, 0]);

    // ---- chest core
    if (spine) {
      mount(spine, part(sph(0.055, 12), ember), [0, 1.28, 0.16], [0, 0, 0]);
      var ring = part(torus(0.085, 0.014), emberDim);
      ring.rotation.x = Math.PI / 2;
      mount(spine, ring, [0, 1.28, 0.16], [Math.PI / 2, 0, 0]);
    }

    // ---- cape to the floor
    if (spine) {
      var cape = part(cloth(0.44, 0.76, 1.12, 9, 0.12, 0.05, 0.015), mat(def, 'cape'));
      mount(spine, cape, [0, 1.50, -0.12], [0.1, 0, 0]);
    }

    // ---- greatsword planted point-down in front of him: built here rather than
    // through propKit, whose hand mount did not survive the boss pose. The tip
    // sits at the floor and the grip at his chest, so it stands taller than he is.
    try {
      var sw = new K.Group();
      var blade = new K.Group();
      var bladePts = [[0, 0], [0.085, 0.22], [0.105, 1.30], [0.07, 1.44], [0.035, 1.44],
                      [-0.035, 1.44], [-0.07, 1.44], [-0.105, 1.30], [-0.085, 0.22]];
      blade.add(part(prism(bladePts, 0.045), steel));
      var fuller = part(box(0.026, 1.1, 0.02), emberDim);
      fuller.position.set(0, 0.82, 0.026); blade.add(fuller);
      var guard = part(box(0.52, 0.07, 0.10), emberDim);
      guard.position.y = 1.48; blade.add(guard);
      var grip = part(cyl(0.032, 0.034, 0.34, 8), bossMat('leather', 0x2a1d16, 0.05, 0.7));
      grip.position.y = 1.67; blade.add(grip);
      var pommel = part(sph(0.06, 8), emberDim);
      pommel.position.y = 1.87; blade.add(pommel);
      // 0.75 keeps the sword taller than he is without it covering his face
      blade.scale.setScalar(0.75);
      sw.add(blade);
      if (spine) mount(spine, sw, [0.50, 0, 0.30], [0, 0, 0]);
    } catch (e) { warnOnce('boss sword', e); }

    // The engine tints the boss red on spawn. That pass lands after art's own
    // pass in the shipped flow (measured on v127: iron 0x363c45 set by art is
    // read back as 0x743132), so re-assert the palette once the spawn pass has
    // finished. Two shots, because the room spawn and the tint are not ordered
    // the same way on every entry.
    var repaint = function () {
      try {
        iron.color.setHex(0x363c45); steel.color.setHex(0x6a727c);
        ember.color.setHex(0xff6a2a); emberDim.color.setHex(0xb4471f);
        var body = model.getObjectByName('Warrior_Body');
        if (body && body.material && !Array.isArray(body.material) && body.material.color) {
          body.material.color.setHex(def.cloth);
        }
      } catch (e) { }
    };
    setTimeout(repaint, 350);
    setTimeout(repaint, 1200);

    // ---- ground aura: two ember rings that ride with him
    [[0.62, 0.03], [0.42, 0.02]].forEach(function (r) {
      var aura = part(torus(r[0], r[1]), ember);
      aura.rotation.x = Math.PI / 2;
      aura.position.set(0, 0.02, 0);
      G.add(aura);
    });
    return def;
  }

  // ------------------------------------------------------------------ arena
  // The boss has to read as the end of the run before he moves, so the room he
  // stands in is dressed as an arena: a dais under his feet, a ring of broken
  // pillars, an ember light and a light shaft. It keys off where he actually
  // stands, so it follows him into room three without touching the room builder.
  function dressArena() {
    var list = window.__enemies || [];
    var boss = null;
    for (var i = 0; i < list.length; i++) {
      var c = list[i] && list[i].cfg;
      if (c && (c.boss || c.kind === 'boss') && list[i].root) { boss = list[i]; break; }
    }
    if (!boss) return null;
    var root = boss.root;
    var top = root; while (top.parent) top = top.parent;

    var room = null, best = 1e9;
    top.children.forEach(function (g) {
      if (!g.isGroup || g === root || g.children.length < 30) return;
      var d = Math.abs(g.position.x - root.position.x) + Math.abs(g.position.z - root.position.z);
      if (d < best) { best = d; room = g; }
    });
    if (!room || best > 9) return null;
    if (room.userData.arenaDressed) return 'already';
    room.userData.arenaDressed = true;

    var bx = root.position.x - room.position.x;
    var bz = root.position.z - room.position.z;

    // The room is 14 x 14 centred on the room group, its playable box is the
    // middle +-6.2 (room three: x +-6.2, z 21.8 to 34.2), the entry is centred
    // on the south wall, and collision is a box clamp with nothing else. So the
    // rule here is: nothing solid inside the box, nothing at all inside the 4 m
    // slam radius around the boss, and the entry lane stays clear. Everything
    // that has to be seen but not walked into lives in the wall band.
    var IN = 6.2;      // playable half-extent
    var OUT = 6.62;    // wall band, just outside the playable box
    var SLAM = 4.0;    // keep this radius around the boss empty
    var LANE = 2.4;    // half-width of the entry lane on the south wall

    // borrow the room's own stone and flame materials: already loaded, already
    // the right colour family, no new texture
    var stoneSrc = null, basicSrc = null, PL = null;
    room.traverse(function (o) {
      if (o.isMesh && o.material && !Array.isArray(o.material)) {
        if (!stoneSrc && o.material.isMeshStandardMaterial && o.material.map) stoneSrc = o.material;
        if (!basicSrc && o.material.isMeshBasicMaterial) basicSrc = o.material;
      }
    });
    top.traverse(function (o) { if (!PL && o.isPointLight) PL = o.constructor; });

    var stone = stoneSrc ? stoneSrc.clone() : null;
    if (stone) { stone.color.setHex(0x7d848d); stone.roughness = 0.95; stone.metalness = 0.04; }
    var dark = stoneSrc ? stoneSrc.clone() : null;
    if (dark) { dark.color.setHex(0x4e545c); dark.roughness = 0.98; }
    var emberMat = basicSrc ? basicSrc.clone() : null;
    if (emberMat) {
      emberMat.color.setHex(0xff7a30);
      emberMat.transparent = true; emberMat.opacity = 0.55;
      emberMat.depthWrite = false; emberMat.side = 2;
    }

    var A = new K.Group();
    A.userData.artProp = true;
    A.name = 'Arena';

    // ---- floor inlay: flush, so the player walks over it and never into it
    var inlay = part(cyl(4.6, 4.6, 0.02, 40), dark || stone);
    inlay.position.set(bx, 0.012, bz);
    inlay.castShadow = false; inlay.receiveShadow = true;
    A.add(inlay);

    if (emberMat) {
      [[3.9, 0.055], [3.35, 0.03], [1.15, 0.04]].forEach(function (r) {
        var ring = part(torus(r[0], r[1]), emberMat);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(bx, 0.03, bz);
        ring.castShadow = false;
        A.add(ring);
      });
      // entry threshold, flush, marking the approach without blocking it
      [1, -1].forEach(function (s) {
        var bar = part(box(0.16, 0.02, 2.2), emberMat);
        bar.position.set(s * 2.1, 0.03, -IN + 0.35);
        bar.castShadow = false;
        A.add(bar);
      });
    }

    // ---- pillars live in the wall band only: outside the playable box, and
    // never in the entry lane or inside the slam radius
    var spots = [];
    [-4.4, 0, 4.4].forEach(function (z) { spots.push([-OUT, z]); spots.push([OUT, z]); });
    [0].forEach(function (x) { spots.push([x, OUT]); });
    [-4.6, 4.6].forEach(function (x) { spots.push([x, -OUT]); });   // entry wall, lane kept clear
    spots.forEach(function (sp, k) {
      var px = sp[0], pz = sp[1];
      if (Math.abs(px) < LANE && pz < 0) return;                     // entry lane
      var dx = px - bx, dz = pz - bz;
      if (Math.sqrt(dx * dx + dz * dz) < SLAM) return;               // slam radius
      var h = 2.5 + (k % 3) * 0.45;
      var col = part(cyl(0.26, 0.32, h, 8), dark || stone);
      col.position.set(px, h / 2, pz);
      A.add(col);
      var cap = part(box(0.86, 0.16, 0.86), dark || stone);
      cap.position.set(px, h + 0.08, pz);
      A.add(cap);
      if (emberMat && (k === 1 || k === 3)) {
        var bowl = part(cyl(0.3, 0.18, 0.18, 10), dark || stone);
        bowl.position.set(px, h + 0.24, pz);
        A.add(bowl);
        var flame = part(cone(0.16, 0.42, 7), emberMat);
        flame.position.set(px, h + 0.52, pz);
        flame.castShadow = false;
        A.add(flame);
      }
    });

    // ---- light shaft: no collision, so it can stand over the boss
    if (emberMat) {
      var shaftMat = emberMat.clone();
      shaftMat.opacity = 0.06;
      shaftMat.blending = 2;      // additive
      var shaft = part(cyl(1.9, 3.0, 6.4, 18), shaftMat);
      shaft.position.set(bx, 3.2, bz);
      shaft.castShadow = false;
      A.add(shaft);
    }

    // a dim ember light high above him: enough to warm the inlay, not enough to
    // paint the boss orange (the engine already tints him at spawn)
    if (PL) {
      var pl = new PL(0xffb877, 5, 15, 2);
      pl.position.set(bx, 4.4, bz);
      A.add(pl);
    }

    room.add(A);
    // the inlay is 2 cm: lift him by exactly that so he is not sunk in it
    root.position.y += 0.02;
    if (window.console) console.log('art: arena dressed at ' + bx.toFixed(1) + ',' + bz.toFixed(1));
    return { x: bx, z: bz };
  }

  // Tilt a whole model forward from its own root, so a crouched enemy reads as
  // a different creature even though it shares the player rig.
  function lean(model, angle) {
    if (model.userData.artLean) { model.userData.artLean.rotation.x = angle; return; }
    var parent = model.parent;
    if (!parent) return;
    var w = new K.Group();
    parent.add(w);
    w.add(model);
    w.rotation.x = angle;
    model.userData.artLean = w;
  }

  // ----------------------------------------------------------------- lights
  function rimLights() {
    if (window.__artLights) return;
    var root = scene;
    var key = new K.Light(0xffd9a0, 0.78);
    key.position.set(-6, 7, -7);
    var fill = new K.Light(0x9fc8ff, 0.42);
    fill.position.set(7, 4, 5);
    root.add(key); root.add(fill);
    window.__artLights = { key: key, fill: fill };
  }

  // ------------------------------------------------------------------- boot
  // Dress every enemy that exists right now. Room two's enemies spawn after boot,
  // so this is also the entry point to call once a room is live.
  function shapeEnemies(classKey) {
    // The regular enemy is a Quaternius orc (CC0) now, not the knight body. Every
    // prop below is positioned from measurements taken on the knight mesh, so on
    // the orc they hang in mid-air beside the body instead of in its hands. When
    // the orc template is in the build (the bundle sets window.__orcSrc when it loads
    // it), leave the enemies alone and dress only the arena. Nothing else here changes.
    if (window.__orcSrc || window.__ORC_T) {
      try { dressArena(); } catch (e) { warnOnce('arena', e); }
      return 0;
    }
    var list = window.__enemies || [];
    var variants = ['ghoul', 'ghoul', 'brute', 'wraith'];
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      // the boss is picked by what he is, not by where he sits in the spawn list:
      // his index moves every time a room is rebuilt
      var cfg = list[i] && list[i].cfg;
      var key = (cfg && (cfg.boss || cfg.kind === 'boss')) ? 'warden' : variants[i % variants.length];
      try { if (shapeEnemy(list[i], key, i)) n++; } catch (e) { warnOnce('enemy ' + i, e); }
    }
    try { dressArena(); } catch (e) { warnOnce('arena', e); }
    return n;
  }

  function apply(classKey, opts) {
    opts = opts || {};
    var def = null;
    if (!opts.enemiesOnly) {
      if (!hero) return null;
      try { def = dressHero(classKey || 'gold'); } catch (e) { warnOnce('hero dress', e); }
      try { rimLights(); } catch (e) { warnOnce('rim lights', e); }
    }
    var n = shapeEnemies(classKey);
    if (classKey) window.__art.current = classKey;
    if (opts.enemiesOnly) return { enemies: n };
    return def ? { cls: def.ar, weapon: def.weapon } : null;
  }

  var WARNED = {};
  function warnOnce(where, e) {
    if (WARNED[where]) return;
    WARNED[where] = true;
    if (window.console) console.warn('art: skipped ' + where + ' (' + (e && e.message ? e.message : e) + ')');
  }

  var bootTimer = null;
  function boot() {
    if (window.__art.ready || bootTimer) return;
    var tries = 0;
    var timer = bootTimer = setInterval(function () {
      tries++;
      if (window.__ready && window.__hero && window.__hero.model) {
        clearInterval(timer); bootTimer = null;
        hero = window.__hero;
        scene = hero.root;
        while (scene.parent) scene = scene.parent;
        try { collect(); } catch (e) { console.warn('art collect failed', e); return; }
        var q = new URLSearchParams(location.search);
        try { apply(q.get('class') || 'gold'); } catch (e) { warnOnce('boot apply', e); }
        window.__art.ready = true;
        console.log('art ready', window.__art.current);
      } else if (tries > 400) { clearInterval(timer); bootTimer = null; }
    }, 100);
  }

  window.__art = { classes: CLASSES, enemies: ENEMIES, apply: apply, shapeEnemies: shapeEnemies, dressArena: dressArena, boot: boot, ready: false, current: null };
  boot();
})();
