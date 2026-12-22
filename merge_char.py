"""Normalise a .gltf (+ external .bin and .png) into one embedded JSON+binary,
then merge a body and an outfit into a single skinned GLB."""
import json, struct, os, io, sys
from PIL import Image

def load_gltf(path):
    j = json.load(open(path))
    base = os.path.dirname(path)
    return j, base

def read_buffer(j, base, i):
    uri = j['buffers'][i]['uri']
    return open(os.path.join(base, uri), 'rb').read()

def encode_image(path, max_size, is_color):
    im = Image.open(path)
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGB')
    w, h = im.size
    s = min(1.0, max_size / max(w, h))
    if s < 1.0:
        im = im.resize((max(1, int(w * s)), max(1, int(h * s))), Image.LANCZOS)
    buf = io.BytesIO()
    if is_color:
        im.convert('RGB').save(buf, 'JPEG', quality=88, optimize=True)
        return buf.getvalue(), 'image/jpeg'
    im.convert('RGB').save(buf, 'PNG', optimize=True)
    return buf.getvalue(), 'image/png'

def normalize(path, color_max=1024, other_max=512):
    j, base = load_gltf(path)
    assert len(j['buffers']) == 1, 'expected one buffer'
    src = read_buffer(j, base, 0)
    blob = bytearray()
    new_views = []
    for bv in j['bufferViews']:
        off = bv.get('byteOffset', 0)
        data = src[off:off + bv['byteLength']]
        while len(blob) % 4:
            blob.append(0)
        nb = {k: v for k, v in bv.items() if k not in ('byteOffset', 'byteLength', 'buffer')}
        nb['buffer'] = 0
        nb['byteOffset'] = len(blob)
        nb['byteLength'] = len(data)
        blob.extend(data)
        new_views.append(nb)
    for acc in j['accessors']:
        if 'bufferView' in acc:
            acc['bufferView'] = acc['bufferView']
    # images: embed
    image_names = [im.get('uri', '') for im in j.get('images', [])]
    for k, im in enumerate(j.get('images', [])):
        uri = im.get('uri')
        if not uri:
            continue
        is_color = 'BaseColor' in uri or 'Dark' in uri or 'Emission' in uri or 'Brown' in uri
        fp = os.path.join(base, uri)
        if not os.path.exists(fp):
            alt = os.path.join(base, uri.replace('_png.png', '.png').replace('_png', ''))
            fp = alt if os.path.exists(alt) else None
        if fp:
            data, mime = encode_image(fp, color_max if is_color else other_max, is_color)
        else:
            fill = (128, 128, 255) if 'Normal' in uri else (255, 255, 255)
            im = Image.new('RGB', (4, 4), fill)
            buf = io.BytesIO(); im.save(buf, 'PNG')
            data, mime = buf.getvalue(), 'image/png'
            print('  placeholder for', uri)
        while len(blob) % 4:
            blob.append(0)
        new_views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(data)})
        blob.extend(data)
        im['bufferView'] = len(new_views) - 1
        im['mimeType'] = mime
        del im['uri']
    j['bufferViews'] = new_views
    j['buffers'] = [{'byteLength': len(blob)}]
    return j, bytes(blob)

def merge(A, Abin, B, Bbin, tag):
    nA = {k: len(A.get(k, [])) for k in ('accessors', 'meshes', 'materials', 'textures', 'images', 'bufferViews', 'samplers', 'nodes')}
    pad = (4 - len(Abin) % 4) % 4
    buf = Abin + b'\x00' * pad
    off = len(buf)
    for bv in B['bufferViews']:
        bv['byteOffset'] = bv.get('byteOffset', 0) + off
        bv['buffer'] = 0
    A['bufferViews'] += B['bufferViews']
    for acc in B['accessors']:
        if 'bufferView' in acc:
            acc['bufferView'] += nA['bufferViews']
    A['accessors'] += B['accessors']
    for im in B.get('images', []):
        if 'bufferView' in im:
            im['bufferView'] += nA['bufferViews']
    for m in B['meshes']:
        for pr in m['primitives']:
            if 'material' in pr:
                pr['material'] += nA['materials']
            pr['attributes'] = {k: v + nA['accessors'] for k, v in pr['attributes'].items()}
            if 'indices' in pr:
                pr['indices'] += nA['accessors']
            pr.pop('targets', None)
    A['materials'] += B['materials']
    for t in B.get('textures', []):
        t['source'] = t['source'] + nA['images']
        t['sampler'] = t.get('sampler', 0) + nA['samplers']
    A['textures'] = A.get('textures', []) + B.get('textures', [])
    A['images'] = A.get('images', []) + B.get('images', [])
    A['samplers'] = A.get('samplers', []) + B.get('samplers', [])
    A['meshes'] += B['meshes']
    for mi, m in enumerate(B['meshes']):
        A['nodes'].append({'name': f'{tag}_{m.get("name", "part")}', 'mesh': nA['meshes'] + mi, 'skin': 0})
        A['scenes'][0]['nodes'].append(len(A['nodes']) - 1)
    buf += Bbin
    A['buffers'] = [{'byteLength': len(buf)}]
    return A, buf

def write_glb(path, j, bin_):
    jb = json.dumps(j, separators=(',', ':')).encode()
    jb += b' ' * ((4 - len(jb) % 4) % 4)
    bb = bin_ + b'\x00' * ((4 - len(bin_) % 4) % 4)
    total = 12 + 8 + len(jb) + 8 + len(bb)
    out = struct.pack('<III', 0x46546C67, 2, total)
    out += struct.pack('<II', len(jb), 0x4E4F534A) + jb
    out += struct.pack('<II', len(bb), 0x004E4942) + bb
    open(path, 'wb').write(out)
    print(path, len(out), 'bytes')

if __name__ == '__main__':
    body_path, outfit_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
    A, Abin = normalize(body_path)
    B, Bbin = normalize(outfit_path)
    ja = [A['nodes'][n].get('name') for n in A['skins'][0]['joints']]
    jb = [B['nodes'][n].get('name') for n in B['skins'][0]['joints']]
    if ja != jb:
        print('JOINT MISMATCH')
        print(ja[:10], jb[:10])
        sys.exit(1)
    print('joints match:', len(ja))
    C, Cbin = merge(A, Abin, B, Bbin, 'outfit')
    write_glb(out_path, C, Cbin)
