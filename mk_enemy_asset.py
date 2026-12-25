"""Build a slim enemy GLB for Al-Arbaa from a Quaternius monster GLB.

- keeps only the animation clips the game drives, renamed to the clip names the
  game already asks for (so the enemy needs no clip mapping at all)
- drops vertex attributes nothing uses (UVs: these monsters have no textures)
- repacks the binary buffer with only referenced accessors
- quantises normals / skin weights / joint indices, widens indices to uint16
- can bake a uniform scale into the root node so the model arrives in metres

usage: python3 mk_enemy_asset.py in.glb out.glb [scale]
"""
import json, struct, sys, array

# Keep the clip names the game's own table looks up: it maps its action names
# (Idle_Loop, Walk_Loop, ...) onto "CharacterArmature|<name>" clips, exactly the
# way it already does for the hero. So the source names stay untouched.
KEEP = ('Idle', 'Walk', 'Run', 'Weapon', 'Punch', 'HitReact', 'Death')
DROP_ATTRS = ('TANGENT', 'TEXCOORD_0', 'TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3')

CT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
TYPE_N = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}
FMT = {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}


def load_glb(path):
    d = open(path, 'rb').read()
    assert d[:4] == b'glTF', 'not a glb'
    off = 12
    js = None
    binb = b''
    while off < len(d):
        clen, ctype = struct.unpack('<II', d[off:off + 8])
        off += 8
        chunk = d[off:off + clen]
        off += clen
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            binb = chunk
    return js, binb


def save_glb(path, j, b):
    jb = json.dumps(j, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = b + b'\x00' * ((4 - len(b) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb
    out += struct.pack('<II', len(bb), 0x004E4942) + bb
    open(path, 'wb').write(out)
    print(path, len(out), 'bytes')


def read_accessor(j, b, idx):
    a = j['accessors'][idx]
    n = TYPE_N[a['type']]
    esz = CT_SIZE[a['componentType']]
    elem = n * esz
    count = a['count']
    bv = j['bufferViews'][a['bufferView']]
    base = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or elem
    if stride == elem:
        return b[base:base + count * elem]
    out = bytearray()
    for i in range(count):
        o = base + i * stride
        out += b[o:o + elem]
    return bytes(out)


def values(j, b, idx):
    a = j['accessors'][idx]
    raw = read_accessor(j, b, idx)
    arr = array.array(FMT[a['componentType']])
    arr.frombytes(raw)
    n = TYPE_N[a['type']]
    return [tuple(arr[i * n:(i + 1) * n]) for i in range(a['count'])], n


def pack(vals, ctype, n, normalized):
    arr = array.array(FMT[ctype])
    for v in vals:
        arr.extend(v)
    return arr.tobytes(), {'componentType': ctype, 'type': {1: 'SCALAR', 2: 'VEC2', 3: 'VEC3', 4: 'VEC4', 9: 'MAT3', 16: 'MAT4'}[n],
                           'count': len(vals), 'normalized': normalized}


def quantize(j, b, idx):
    """Return (bytes, accessor overrides) for a quantised copy of accessor idx."""
    a = j['accessors'][idx]
    ct = a['componentType']
    if ct != 5126:
        return read_accessor(j, b, idx), {}
    vals, n = values(j, b, idx)
    name = a.get('name', '')
    if n == 3:  # normals
        out = []
        for v in vals:
            L = (v[0] ** 2 + v[1] ** 2 + v[2] ** 2) ** 0.5 or 1.0
            out.append(tuple(max(-127, min(127, round(c / L * 127))) for c in v))
        raw, over = pack(out, 5120, 3, True)
        return raw, over
    if n == 4:  # skin weights
        out = []
        for v in vals:
            q = [max(0, min(255, round(c * 255))) for c in v]
            s = sum(q)
            if s and s != 255:
                k = q.index(max(q))
                q[k] = max(0, min(255, q[k] + (255 - s)))
            out.append(tuple(q))
        raw, over = pack(out, 5121, 4, True)
        return raw, over
    return read_accessor(j, b, idx), {}


def rebuild(src, dst, scale=None):
    j, b = load_glb(src)

    # ---- animations: keep the driven clips, renamed to the game's names
    anims = []
    for a in j.get('animations', []):
        name = a.get('name') or ''
        if name.split('|')[-1] in KEEP:
            anims.append(a)
    j['animations'] = anims

    # ---- no textures in these monsters: drop every vertex attribute nothing uses
    textured = bool(j.get('images'))
    for m in j['meshes']:
        for p in m['primitives']:
            for at in DROP_ATTRS:
                if at.startswith('TEXCOORD') and textured:
                    continue
                p['attributes'].pop(at, None)

    used = []

    def use(i):
        if i not in used:
            used.append(i)

    for m in j['meshes']:
        for p in m['primitives']:
            for at in p['attributes'].values():
                use(at)
            if 'indices' in p:
                use(p['indices'])
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            use(s['inverseBindMatrices'])
    for a in j['animations']:
        for s in a['samplers']:
            use(s['input'])
            use(s['output'])

    # which accessor is a normal / weight / joint attribute?
    role = {}
    for m in j['meshes']:
        for p in m['primitives']:
            for k, v in p['attributes'].items():
                role[v] = k
    for s in j.get('skins', []):
        pass

    # ---- repack: quantise where it is free, one tight bufferView per accessor
    new_bin = bytearray()
    new_views = []
    new_acc = []
    remap = {}
    for idx in used:
        a = dict(j['accessors'][idx])
        r = role.get(idx, '')
        if r == 'NORMAL' or r == 'WEIGHTS_0':
            data, over = quantize(j, b, idx)
        elif r == 'JOINTS_0':
            vals, n = values(j, b, idx)
            data, over = pack([tuple(int(c) for c in v) for v in vals], 5121, 4, False)
        elif r == 'INDICES':
            vals, n = values(j, b, idx)
            mx = max(max(v) for v in vals)
            ct = 5123 if mx < 65536 else 5125
            data, over = pack(vals, ct, 1, False)
        else:
            data = read_accessor(j, b, idx)
            over = {}
        while len(new_bin) % 4:
            new_bin += b'\x00'
        new_views.append({'buffer': 0, 'byteOffset': len(new_bin), 'byteLength': len(data)})
        new_bin += data
        a['bufferView'] = len(new_views) - 1
        a.pop('byteOffset', None)
        a.pop('normalized', None)
        a.update(over)
        new_acc.append(a)
        remap[idx] = len(new_acc) - 1
    while len(new_bin) % 4:
        new_bin += b'\x00'

    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: remap[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = remap[p['indices']]
    for s in j.get('skins', []):
        if 'inverseBindMatrices' in s:
            s['inverseBindMatrices'] = remap[s['inverseBindMatrices']]
    for a in j['animations']:
        for s in a['samplers']:
            s['input'] = remap[s['input']]
            s['output'] = remap[s['output']]

    j['accessors'] = new_acc
    j['bufferViews'] = new_views
    j['buffers'] = [{'byteLength': len(new_bin)}]

    if scale:
        root_idx = j['scenes'][j.get('scene', 0)]['nodes'][0]
        n = j['nodes'][root_idx]
        s = n.get('scale', [1, 1, 1])
        n['scale'] = [s[0] * scale, s[1] * scale, s[2] * scale]

    save_glb(dst, j, bytes(new_bin))


if __name__ == '__main__':
    src, dst = sys.argv[1], sys.argv[2]
    sc = float(sys.argv[3]) if len(sys.argv) > 3 else None
    rebuild(src, dst, scale=sc)
