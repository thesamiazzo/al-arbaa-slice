"""Slim a merged character GLB: drop vertex-colour and extra UV sets, drop hair
primitives, rebuild the buffer with only what is used, re-encode textures."""
import json, struct, sys, io, os
from PIL import Image

DROP_AUX = True
DROP_ATTRS = ('COLOR_0', 'COLOR_1', 'COLOR_2', 'TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3', 'TANGENT')
DROP_MAT_KEYWORDS = ('Hair',)

def load_glb(path):
    d = open(path, 'rb').read()
    ln = struct.unpack('<I', d[12:16])[0]
    j = json.loads(d[20:20 + ln])
    bin_off = 20 + ln + 8
    bin_len = struct.unpack('<I', d[20 + ln:20 + ln + 4])[0]
    return j, d[bin_off:bin_off + bin_len]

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

def main(src, dst, color_max=512, other_max=256, no_textures=False):
    j, b = load_glb(src)
    # drop hair meshes
    keep_mats = []
    remap_mat = {}
    for i, m in enumerate(j.get('materials', [])):
        if any(k.lower() in (m.get('name') or '').lower() for k in DROP_MAT_KEYWORDS):
            remap_mat[i] = None
        else:
            remap_mat[i] = len(keep_mats)
            keep_mats.append(m)
    new_meshes = []
    mesh_remap = {}
    for mi, m in enumerate(j['meshes']):
        prims = []
        for p in m['primitives']:
            if remap_mat.get(p.get('material')) is None:
                continue
            p['material'] = remap_mat[p['material']]
            for a in DROP_ATTRS:
                p['attributes'].pop(a, None)
            p.pop('targets', None)
            prims.append(p)
        if prims:
            m['primitives'] = prims
            mesh_remap[mi] = len(new_meshes)
            new_meshes.append(m)
        else:
            mesh_remap[mi] = None
    j['meshes'] = new_meshes
    for node in j['nodes']:
        if 'mesh' in node:
            r = mesh_remap.get(node['mesh'])
            if r is None:
                del node['mesh']
            else:
                node['mesh'] = r
    j['materials'] = keep_mats
    if no_textures:
        for m in j['materials']:
            pbr = m.get('pbrMetallicRoughness', {})
            pbr.pop('baseColorTexture', None)
            pbr.pop('metallicRoughnessTexture', None)
            m.pop('normalTexture', None)
            m.pop('occlusionTexture', None)
            m.pop('emissiveTexture', None)
            pbr['roughnessFactor'] = 0.6
            pbr['metallicFactor'] = 0.0
        j['images'] = []
        j['textures'] = []
    if DROP_AUX:
        for m in j['materials']:
            pbr = m.get('pbrMetallicRoughness', {})
            pbr.pop('metallicRoughnessTexture', None)
            m.pop('normalTexture', None)
            m.pop('occlusionTexture', None)
            pbr['roughnessFactor'] = 0.75
            pbr['metallicFactor'] = 0.0
    # re-encode images
    new_img_data = {}
    for k, im in enumerate(j.get('images', [])):
        bv = j['bufferViews'][im['bufferView']]
        raw = b[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        img = Image.open(io.BytesIO(raw))
        is_color = im.get('mimeType') == 'image/jpeg'
        if img.mode not in ('RGB', 'RGBA'):
            img = img.convert('RGB')
        w, h = img.size
        s = min(1.0, (color_max if is_color else other_max) / max(w, h))
        if s < 1.0:
            img = img.resize((max(1, int(w * s)), max(1, int(h * s))), Image.LANCZOS)
        buf = io.BytesIO()
        if is_color:
            img.convert('RGB').save(buf, 'JPEG', quality=88, optimize=True)
        else:
            img.convert('RGB').save(buf, 'PNG', optimize=True)
        new_img_data[k] = buf.getvalue()
    # rebuild buffer: used accessors
    used_acc = set()
    for m in j['meshes']:
        for p in m['primitives']:
            used_acc.update(p['attributes'].values())
            if 'indices' in p:
                used_acc.add(p['indices'])
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk:
            used_acc.add(sk['inverseBindMatrices'])
    for a in j.get('animations', []):
        for s in a['samplers']:
            used_acc.add(s['input']); used_acc.add(s['output'])
    used_bv = set()
    for i in used_acc:
        if 'bufferView' in j['accessors'][i]:
            used_bv.add(j['accessors'][i]['bufferView'])
    blob = bytearray()
    view_map = {}
    new_views = []
    for i, bv in enumerate(j['bufferViews']):
        if i not in used_bv:
            continue
        off = bv.get('byteOffset', 0)
        data = b[off:off + bv['byteLength']]
        while len(blob) % 4:
            blob.append(0)
        nb = {k: v for k, v in bv.items() if k not in ('byteOffset', 'byteLength', 'buffer')}
        nb['buffer'] = 0
        nb['byteOffset'] = len(blob)
        nb['byteLength'] = len(data)
        blob.extend(data)
        view_map[i] = len(new_views)
        new_views.append(nb)
    for k, data in new_img_data.items():
        while len(blob) % 4:
            blob.append(0)
        j['images'][k]['bufferView'] = len(new_views)
        new_views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
        blob.extend(data)
    j['bufferViews'] = new_views
    for i, acc in enumerate(j['accessors']):
        if i in used_acc and 'bufferView' in acc:
            acc['bufferView'] = view_map[acc['bufferView']]
    j['buffers'] = [{'byteLength': len(blob)}]
    # drop accessors that are no longer referenced (renumber)
    acc_remap = {}
    new_acc = []
    for i, a in enumerate(j['accessors']):
        if i in used_acc:
            acc_remap[i] = len(new_acc)
            new_acc.append(a)
    j['accessors'] = new_acc
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: acc_remap[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = acc_remap[p['indices']]
    for sk in j.get('skins', []):
        if 'inverseBindMatrices' in sk:
            sk['inverseBindMatrices'] = acc_remap[sk['inverseBindMatrices']]
    save_glb(dst, j, bytes(blob))

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 512, no_textures=(len(sys.argv) > 4 and sys.argv[4] == 'notex'))
