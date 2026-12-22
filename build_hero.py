import sys, os
sys.path.insert(0, '/tmp/build3d')
from merge_char import normalize, merge, write_glb

UBC = "/tmp/itch/ubc/Universal Base Characters[Standard]/Base Characters/Godot - UE"
PARTS = "/tmp/itch/outfits/Modular Character Outfits - Fantasy[Standard]/Exports/glTF (Godot-Unreal)/Modular Parts"
BODY = os.path.join(UBC, "Superhero_Male_FullBody.gltf")
parts = sys.argv[1].split(',')
out = sys.argv[2]

A, Abin = normalize(BODY)
for i, p in enumerate(parts):
    path = os.path.join(PARTS, p + '.gltf')
    if not os.path.exists(path):
        print('missing', path); continue
    B, Bbin = normalize(path)
    ja = [A['nodes'][n].get('name') for n in A['skins'][0]['joints']]
    jb = [B['nodes'][n].get('name') for n in B['skins'][0]['joints']]
    assert ja == jb, 'rig mismatch on ' + p
    A, Abin = merge(A, Abin, B, Bbin, p)
    print('merged', p)
write_glb(out, A, Abin)
