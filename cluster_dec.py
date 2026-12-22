"""Vertex-clustering decimator for skinned GLB. Rebuilds each primitive with a
coarser vertex set: cluster vertices on a grid, average pos/normal/uv, merge
skin weights, drop degenerate triangles. Keeps materials and skin as-is."""
import json, struct, sys
IMG_MAX = 160
import numpy as np

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def load_glb(path):
    d = open(path, 'rb').read()
    ln = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + ln])
    off = 20 + ln + 8
    blen = struct.unpack('<I', d[20 + ln:20 + ln + 4])[0]
    return j, d[off:off + blen]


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


def acc_read(j, b, i):
    a = j['accessors'][i]
    bv = j['bufferViews'][a['bufferView']]
    n = NC[a['type']]
    dt = COMP[a['componentType']]
    base = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride') or n * np.dtype(dt).itemsize
    raw = np.frombuffer(b, dtype=np.uint8, count=a['count'] * stride, offset=base)
    raw = raw.reshape(a['count'], stride)
    itemsz = n * np.dtype(dt).itemsize
    out = np.ascontiguousarray(raw[:, :itemsz]).view(dt).reshape(a['count'], n)
    return out


class Buf:
    def __init__(self):
        self.blob = bytearray()
        self.views = []

    def add(self, arr, target=None):
        while len(self.blob) % 4:
            self.blob.append(0)
        data = arr.tobytes()
        v = {'buffer': 0, 'byteOffset': len(self.blob), 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.blob.extend(data)
        self.views.append(v)
        return len(self.views) - 1


def main(src, dst, cells=64, compact=True):
    j, b = load_glb(src)
    buf = Buf()
    new_acc = []

    def push(arr, ctype, atype, target=None, mn=None, mx=None, normalized=False):
        v = buf.add(arr, target)
        a = {'bufferView': v, 'componentType': ctype, 'count': int(arr.shape[0]), 'type': atype}
        if normalized:
            a['normalized'] = True
        if mn is not None:
            a['min'] = [float(x) for x in mn]
            a['max'] = [float(x) for x in mx]
        new_acc.append(a)
        return len(new_acc) - 1

    out_meshes = []
    tot_in = tot_out = 0
    for m in j['meshes']:
        prims = []
        for p in m['primitives']:
            at = p['attributes']
            pos = acc_read(j, b, at['POSITION']).astype(np.float64)
            nor = acc_read(j, b, at['NORMAL']).astype(np.float64) if 'NORMAL' in at else None
            uv = acc_read(j, b, at['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in at else None
            jo = acc_read(j, b, at['JOINTS_0']).astype(np.float64) if 'JOINTS_0' in at else None
            we = acc_read(j, b, at['WEIGHTS_0']).astype(np.float64) if 'WEIGHTS_0' in at else None
            idx = acc_read(j, b, p['indices']).reshape(-1).astype(np.int64) if 'indices' in p else np.arange(pos.shape[0])
            tot_in += idx.size // 3

            lo = pos.min(axis=0)
            span = float((pos.max(axis=0) - lo).max())
            cell = max(span / cells, 1e-5)
            key = np.floor((pos - lo) / cell).astype(np.int64)
            uniq, inv = np.unique(key, axis=0, return_inverse=True)
            inv = inv.reshape(-1)
            ncl = uniq.shape[0]

            cnt = np.bincount(inv, minlength=ncl).astype(np.float64)
            cpos = np.stack([np.bincount(inv, weights=pos[:, k], minlength=ncl) for k in range(3)], axis=1) / cnt[:, None]
            out = {'POSITION': cpos.astype(np.float32)}
            if nor is not None:
                cn = np.stack([np.bincount(inv, weights=nor[:, k], minlength=ncl) for k in range(3)], axis=1)
                ln = np.linalg.norm(cn, axis=1, keepdims=True)
                ln[ln < 1e-9] = 1
                out['NORMAL'] = (cn / ln).astype(np.float32)
            if uv is not None:
                cu = np.stack([np.bincount(inv, weights=uv[:, k], minlength=ncl) for k in range(uv.shape[1])], axis=1) / cnt[:, None]
                out['TEXCOORD_0'] = cu.astype(np.float32)
            if jo is not None and we is not None:
                nj = int(max(jo.max(), 0)) + 1
                W = np.zeros((ncl, nj))
                for k in range(jo.shape[1]):
                    np.add.at(W, (inv, jo[:, k].astype(np.int64)), we[:, k])
                top = np.argsort(-W, axis=1)[:, :4]
                tw = np.take_along_axis(W, top, axis=1)
                s = tw.sum(axis=1, keepdims=True)
                s[s < 1e-9] = 1
                tw = tw / s
                out['JOINTS_0'] = top.astype(np.uint16)
                out['WEIGHTS_0'] = tw.astype(np.float32)

            tri = inv[idx].reshape(-1, 3)
            good = (tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])
            tri = tri[good]
            srt = np.sort(tri, axis=1)
            _, keep = np.unique(srt, axis=0, return_index=True)
            tri = tri[np.sort(keep)]
            tot_out += tri.size // 3

            prim = {'attributes': {}, 'material': p.get('material', 0)}
            for name, arr in out.items():
                if name == 'POSITION':
                    prim['attributes']['POSITION'] = push(arr, 5126, 'VEC3', 34962, arr.min(axis=0), arr.max(axis=0))
                elif name == 'NORMAL':
                    if compact:
                        q = np.clip(np.round(arr * 32767.0), -32767, 32767).astype(np.int16)
                        prim['attributes']['NORMAL'] = push(q, 5122, 'VEC3', 34962, normalized=True)
                    else:
                        prim['attributes']['NORMAL'] = push(arr, 5126, 'VEC3', 34962)
                elif name == 'TEXCOORD_0':
                    if compact:
                        q = np.clip(np.round(arr * 65535.0), 0, 65535).astype(np.uint16)
                        prim['attributes']['TEXCOORD_0'] = push(q, 5123, 'VEC2', 34962, normalized=True)
                    else:
                        prim['attributes']['TEXCOORD_0'] = push(arr, 5126, 'VEC2', 34962)
                elif name == 'JOINTS_0':
                    if compact:
                        prim['attributes']['JOINTS_0'] = push(arr.astype(np.uint8), 5121, 'VEC4', 34962)
                    else:
                        prim['attributes']['JOINTS_0'] = push(arr, 5123, 'VEC4', 34962)
                elif name == 'WEIGHTS_0':
                    if compact:
                        q = np.clip(np.round(arr * 255.0), 0, 255).astype(np.uint8)
                        prim['attributes']['WEIGHTS_0'] = push(q, 5121, 'VEC4', 34962, normalized=True)
                    else:
                        prim['attributes']['WEIGHTS_0'] = push(arr, 5126, 'VEC4', 34962)
            prim['indices'] = push(tri.reshape(-1).astype(np.uint32), 5125, 'SCALAR', 34963)
            prim['mode'] = 4
            prims.append(prim)
        out_meshes.append({'name': m.get('name', ''), 'primitives': prims})
    j['meshes'] = out_meshes

    # skin inverse bind matrices -> copy through
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk:
            ibm = acc_read(j, b, sk['inverseBindMatrices']).astype(np.float32)
            sk['inverseBindMatrices'] = push(ibm, 5126, 'MAT4')
    # animations copied through unchanged
    for a in j.get('animations', []):
        for s in a['samplers']:
            for k in ('input', 'output'):
                acc = j['accessors'][s[k]]
                arr = acc_read(j, b, s[k]).astype(COMP[acc['componentType']])
                mn = arr.min(axis=0) if acc.get('min') else None
                mx = arr.max(axis=0) if acc.get('max') else None
                s[k] = push(arr, acc['componentType'], acc['type'], None, mn, mx)

    # strip secondary texture maps, keep base colour only
    for m in j.get('materials', []):
        for k in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            m.pop(k, None)
        pbr = m.get('pbrMetallicRoughness', {})
        pbr.pop('metallicRoughnessTexture', None)
        pbr['metallicFactor'] = 0.0
        pbr['roughnessFactor'] = 0.72
        m['pbrMetallicRoughness'] = pbr
    # keep only images referenced by a base-colour texture
    texs = j.get('textures', [])
    used_tex = set()
    for m in j.get('materials', []):
        bc = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
        if bc and 'index' in bc:
            used_tex.add(bc['index'])
    if texs:
        remap_tex = {}
        keep_tex = []
        for i, t in enumerate(texs):
            if i in used_tex:
                remap_tex[i] = len(keep_tex)
                keep_tex.append(t)
        j['textures'] = keep_tex
        for m in j.get('materials', []):
            bc = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
            if bc and bc.get('index') in remap_tex:
                bc['index'] = remap_tex[bc['index']]
            elif bc:
                m.get('pbrMetallicRoughness', {}).pop('baseColorTexture', None)
        used_img = set(t['source'] for t in keep_tex if 'source' in t)
        remap_img = {}
        keep_img = []
        for i, im in enumerate(j.get('images', [])):
            if i in used_img:
                remap_img[i] = len(keep_img)
                keep_img.append(im)
        j['images'] = keep_img
        for t in j['textures']:
            if t.get('source') in remap_img:
                t['source'] = remap_img[t['source']]
    # images: re-encode at reduced size
    if j.get('images'):
        import io
        from PIL import Image
        for im in j['images']:
            bv = j['bufferViews'][im['bufferView']]
            raw = b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
            try:
                img = Image.open(io.BytesIO(raw))
                if img.mode not in ('RGB', 'RGBA'):
                    img = img.convert('RGB')
                w, h = img.size
                cap = IMG_MAX
                if max(w, h) > cap:
                    sc = cap / max(w, h)
                    img = img.resize((max(1, int(w * sc)), max(1, int(h * sc))), Image.LANCZOS)
                out = io.BytesIO()
                img.convert('RGB').save(out, 'JPEG', quality=84, optimize=True)
                data = out.getvalue()
                im['mimeType'] = 'image/jpeg'
            except Exception as e:
                data = raw
            im['bufferView'] = buf.add(np.frombuffer(data, dtype=np.uint8))
    j['accessors'] = new_acc
    j['bufferViews'] = buf.views
    j['buffers'] = [{'byteLength': len(buf.blob)}]
    save_glb(dst, j, bytes(buf.blob))
    print('tris', tot_in, '->', tot_out)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 64, compact=(len(sys.argv) <= 4 or sys.argv[4] != 'plain'))
