#!/usr/bin/env python3
"""Build the page with the Quaternius orc as the regular enemy mesh.

  python3 build_enemy.py <tree_dir> <out_dir> [--orc orc.glb] [--label "v177 orc enemies"]

Works on the exact page that is live (tree/index.html): the bundle inside it is
edited in five documented places and nothing else is touched. The boss keeps the
current mesh in this build; it gets its own in a later change.

Documented bundle edits:
  1. declare two module vars for the orc template and its clip map.
  2. add the orc GLB as a second inlined base64 next to the hero's.
  3. load the orc at startup, build its clip map with the same
     "CharacterArmature|<clip>" keys the hero table already uses, and keep a
     skinned clone as the enemy template.
  4. spawn: every non-boss enemy is cloned from the orc template, keeps its own
     materials (the dark steel tint is for the knight mesh, not a monster), and
     its mixer is fed the orc's clips.
  5. the build label on screen.
"""
import argparse, base64, os, re, sys

ap = argparse.ArgumentParser()
ap.add_argument('src')
ap.add_argument('out')
ap.add_argument('--orc', default=None)
ap.add_argument('--label', default='v177 orc enemies')
a = ap.parse_args()

orc_path = a.orc or os.path.join(a.src, 'assets', 'orc.glb')
orc = base64.b64encode(open(orc_path, 'rb').read()).decode('ascii')

html = open(os.path.join(a.src, 'index.html'), encoding='utf-8').read()
m = re.search(r'<script>(.*?)</script>\s*<script src="art\.js', html, re.S)
assert m, 'bundle not found'
bundle = m.group(1)

def once(old, new, what):
    global bundle
    assert bundle.count(old) == 1, '%s: %d matches' % (what, bundle.count(old))
    bundle = bundle.replace(old, new)

# 1. module vars
once('rl=null,wr=null,q=null,Dt=[]', 'rl=null,wr=null,__ORC_T=null,__ORC_C=null,q=null,Dt=[]', 'vars')

# 2. the orc GLB, inlined next to the hero's
i = bundle.find('var qu="')
assert i >= 0
j = bundle.find('"', i + len('var qu="'))
assert j > i
bundle = bundle[:j + 1] + ';var __ORC_B64="' + orc + '"' + bundle[j + 1:]

# 3. load the orc and keep its template + clip map
CLIPS = ('{Idle_Loop:"CharacterArmature|Idle",Walk_Loop:"CharacterArmature|Walk",'
         'Run_Loop:"CharacterArmature|Run",Sword_Attack:"CharacterArmature|Weapon",'
         'Death01:"CharacterArmature|Death",Hit_Chest:"CharacterArmature|HitReact",'
         'Guard:"CharacterArmature|Idle",Guard_Hit:"CharacterArmature|HitReact",'
         'Dodge:"CharacterArmature|Run",Jump_Loop:"CharacterArmature|Idle",'
         'Fall_Loop:"CharacterArmature|Idle",Roll:"CharacterArmature|Run"}')
ANCHOR = 'a.Idle_Loop.play(),o.update(.4),s.updateMatrixWorld(!0);'
load = ('let __og=await Ku(__ORC_B64),__om=' + CLIPS + ',__osrc={};'
        'for(let __oi of __og.animations||[])__osrc[__oi.name]=__oi;'
        'let __oc={};for(let __ok in __om)__osrc[__om[__ok]]&&(__oc[__ok]=__osrc[__om[__ok]]);'
        '!__oc.Idle_Loop&&__og.animations&&__og.animations[0]&&(__oc.Idle_Loop=__og.animations[0]);'
        'let __ogm=__og.scene;'
        '__ogm.traverse(__oo=>{__oo.isMesh&&(__oo.castShadow=!0,__oo.receiveShadow=!0,__oo.frustumCulled=!1)});'
        '__ORC_T=ic(__ogm),__ORC_C=__oc,window.__orcSrc=__og;')
once(ANCHOR, ANCHOR + load, 'orc load')

# 4. spawn from the orc template (boss keeps the knight for now)
once('let i=!!(t&&t.shield),s=!!(t&&t.splitter),o=!!(t&&t.boss),a=new me,r=ic(rl);',
     'let i=!!(t&&t.shield),s=!!(t&&t.splitter),o=!!(t&&t.boss),__orc=!!(__ORC_T&&!o),a=new me,r=ic(__orc?__ORC_T:rl);',
     'template pick')
once('P.material=_0(P.material),', 'P.material=__orc?P.material:_0(P.material),', 'material pick')
once('for(let P in wr)I[P]=u.clipAction(wr[P]);',
     'let __CL=(__orc?__ORC_C:wr)||wr;for(let P in __CL)I[P]=u.clipAction(__CL[P]);', 'clip map')

new_html = html[:m.start(1)] + bundle + html[m.end(1):]

# 5. label
old_label = re.search(r"var STAMP = 'v\d+ [^']*';", new_html)
assert old_label, 'stamp not found'
new_html = new_html.replace(old_label.group(0), "var STAMP = '%s';" % a.label)

os.makedirs(a.out, exist_ok=True)
p = os.path.join(a.out, 'index.html')
open(p, 'w', encoding='utf-8').write(new_html)
print('orc glb %d bytes -> base64 %d' % (os.path.getsize(orc_path), len(orc)))
print('out', p, os.path.getsize(p), 'bytes')
