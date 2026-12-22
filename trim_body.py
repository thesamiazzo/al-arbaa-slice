"""Keep only the head/neck/hands triangles of the naked base body, so the
clothing underneath is what you see everywhere else."""
import json, struct, sys

KEEP = {'Head', 'neck_01', 'hand_l', 'hand_r'}
for side in ('l', 'r'):
    for f in ('index', 'middle', 'pinky', 'ring', 'thumb'):
        for i in (1, 2, 3, 4):
            KEEP.add(f'{f}_{i:02d}_{side}')

COMP = {5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4), 5126: ('f', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load(path):
    d = open(path, 'rb').read()
    ln = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + ln])
    off = 20 + ln + 8
    blen = struct.unpack('<I', d[20 + ln:20 + ln + 4])[0]
    return j, bytearray(d[off:off + blen])


def save(path, j, b):
    jb = json.dumps(j, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = bytes(b) + b'\x00' * ((4 - len(b) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb
    out += struct.pack('<II', len(bb), 0x004E4942) + bb
    open(path, 'wb').write(out)
    print(path, len(out))


def read_accessor(j, b, idx):
    a = j['accessors'][idx]
    bv = j['bufferViews'][a['bufferView']]
    n = NCOMP[a['type']]
    fmt, size = COMP[a['componentType']]
    base = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or size * n
    out = []
    for i in range(a['count']):
        out.extend(struct.unpack_from('<' + fmt * n, b, base + i * stride))
    return out, a['componentType']


def main(src, dst):
    j, b = load(src)
    joint_names = [j['nodes'][n].get('name', '') for n in j['skins'][0]['joints']]
    trimmed = 0
    for mesh in j['meshes']:
        for prim in mesh['primitives']:
            mat = j['materials'][prim['material']].get('name', '')
            if mat != 'MI_Superhero_Male':
                continue
            joints, _ = read_accessor(j, b, prim['attributes']['JOINTS_0'])
            weights, _ = read_accessor(j, b, prim['attributes']['WEIGHTS_0'])
            idx, ctype = read_accessor(j, b, prim['indices'])
            vcount = j['accessors'][prim['attributes']['POSITION']]['count']
            # dominant bone per vertex
            dom = []
            for v in range(vcount):
                base = v * 4
                best = 0
                bw = -1
                for k in range(4):
                    w = weights[base + k]
                    if w > bw:
                        bw = w
                        best = joints[base + k]
                dom.append(joint_names[best] if best < len(joint_names) else '')
            keep = []
            for t in range(0, len(idx), 3):
                a0, a1, a2 = idx[t], idx[t + 1], idx[t + 2]
                names = (dom[a0], dom[a1], dom[a2])
                if any(n in KEEP for n in names):
                    keep.extend((a0, a1, a2))
            print(' body prim: %d tris -> %d tris' % (len(idx) // 3, len(keep) // 3))
            trimmed += 1
            fmt, size = COMP[ctype]
            while len(b) % 4:
                b.append(0)
            data = struct.pack('<' + fmt * len(keep), *keep)
            j['bufferViews'].append({'buffer': 0, 'byteOffset': len(b), 'byteLength': len(data)})
            b.extend(data)
            j['accessors'].append({
                'bufferView': len(j['bufferViews']) - 1,
                'componentType': ctype,
                'count': len(keep),
                'type': 'SCALAR',
            })
            prim['indices'] = len(j['accessors']) - 1
    j['buffers'] = [{'byteLength': len(b)}]
    save(dst, j, b)
    print('prims trimmed', trimmed)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
