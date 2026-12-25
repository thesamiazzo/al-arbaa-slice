#!/usr/bin/env python3
"""Build the shipped page: pristine bundle from the repo + documented edits + patch.js.

  python3 build.py <src_dir> <out_dir> [--glb NEW.glb] [--art NEW_art.js] [--artver N]

Documented edits to the bundle (all of them, no others):
  1. ri=Hu(G0,{  ->  ri=window.__ui=Hu(G0,{      exposes the HUD state object (joystick vector,
                                                 attack flag) so the auto-attack can steer through
                                                 the game's own input path instead of teleporting.
  2. The carried hero light. slice.js adds a point light to the hero's own object at
     (0.18, 1.05, -0.42) - 42 cm behind his back - intensity 2.5, distance 13, decay 2.
     At that range the inverse-square falloff puts the irradiance on his back in the
     tens, so every material clips to white: that is the white rectangle on his back.
     Moved to 1.15 m behind and lifted to shoulder height, intensity 1.6, distance 9.
  3. --glb replaces the inlined hero GLB (var qu="<base64>").
  4. --artver bumps the art.js?v= tag so browsers refetch the art file.
Everything else - camera, auto-attack, target panel - lives in patch.js.
"""
import os, re, sys, shutil, base64, argparse

ap = argparse.ArgumentParser()
ap.add_argument('src'); ap.add_argument('out')
ap.add_argument('--patch', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), 'patch.js'))
ap.add_argument('--glb'); ap.add_argument('--art'); ap.add_argument('--artver', type=int)
ap.add_argument('--no-light-fix', action='store_true')
a = ap.parse_args()

html = open(os.path.join(a.src, 'index.html'), encoding='utf-8').read()
m = re.search(r'<script>(.*?)</script>\s*<script src="art\.js', html, re.S)
assert m, 'bundle not found in index.html'
bundle = m.group(1)
edits = []

# 1. expose the HUD state
anchor = 'ri=Hu(G0,{heroName:'
if 'window.__ui=' in bundle and bundle.count(anchor) == 0:
    edits.append('__ui hook already applied in this bundle')
elif bundle.count(anchor) == 1:
    bundle = bundle.replace(anchor, 'ri=window.__ui=Hu(G0,{heroName:')
else:
    # a different esbuild version mangles the identifiers; the shape is stable
    mm2 = re.findall(r'=(\w+)\(([\w$]+),\{heroName:', bundle)
    assert len(mm2) == 1, 'hook anchor not unique: %d literal, %d shaped' % (bundle.count(anchor), len(mm2))
    a1, a2 = mm2[0]
    lit = '=%s(%s,{heroName:' % (a1, a2)
    assert bundle.count(lit) == 1
    bundle = bundle.replace(lit, '=window.__ui=%s(%s,{heroName:' % (a1, a2))
edits.append('__ui hook')

# 2. the carried hero light
old_light = 'let l=new lt(16760952,2.5,13,2);l.position.set(.18,1.05,-.42)'
_already = re.search(r'\(16760952,1\.6,9,2\)', bundle)
if _already:
    edits.append('hero light already fixed in this bundle')
    old_light = None
if old_light is not None and bundle.count(old_light) != 1:
    m3 = re.search(r'let (\w+)=new ([\w$]+)\(16760952,[\d.]+,13,2\);\1\.position\.set\(\.18,1\.05,-\.42\)', bundle)
    assert m3, 'hero light anchor not found (literal 0, shaped 0)'
    old_light = m3.group(0)
    new_light = 'let %s=new %s(16760952,1.6,9,2);%s.position.set(.15,1.45,-1.15)' % (m3.group(1), m3.group(2), m3.group(1))
    edits.append('hero light anchor re-derived for %s' % m3.group(2))
if old_light is None:
    pass
elif a.no_light_fix:
    edits.append('hero light left as shipped (travels with the new model)')
else:
    bundle = bundle.replace(old_light, new_light)
    edits.append('hero light moved to 1.15m, intensity 1.6')

# 3. new hero mesh
if a.glb:
    glb = open(a.glb, 'rb').read()
    b64 = base64.b64encode(glb).decode('ascii')
    mm = max(re.finditer(r'"[A-Za-z0-9+/=]{100000,}"', bundle), key=lambda x: len(x.group(0)))
    assert mm.group(0).strip('"') == bundle[mm.start() + 1:mm.end() - 1]
    bundle = bundle[:mm.start()] + '"' + b64 + '"' + bundle[mm.end():]
    edits.append('hero GLB %d bytes -> base64 %d' % (len(glb), len(b64)))

new_html = html[:m.start(1)] + bundle + html[m.end(1):]
assert new_html.count('</body>') == 1

# 4. art version tag
if a.artver:
    n = len(re.findall(r'art\.js\?v=\d+', new_html))
    assert n == 1, 'art.js?v tag count %d' % n
    new_html = re.sub(r'art\.js\?v=\d+', 'art.js?v=%d' % a.artver, new_html)
    edits.append('art.js?v=%d' % a.artver)

patch = open(a.patch, encoding='utf-8').read()
assert '</script' not in patch
new_html = new_html.replace('</body>', '<script>\n' + patch + '\n</script>\n</body>')

os.makedirs(a.out, exist_ok=True)
open(os.path.join(a.out, 'index.html'), 'w', encoding='utf-8').write(new_html)
if a.art:
    shutil.copyfile(a.art, os.path.join(a.out, 'art.js'))
else:
    shutil.copyfile(os.path.join(a.src, 'art.js'), os.path.join(a.out, 'art.js'))
print('edits:', '; '.join(edits))
print('out/index.html', os.path.getsize(os.path.join(a.out, 'index.html')), 'bytes')
