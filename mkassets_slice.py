import base64, json, os
root = os.path.dirname(os.path.abspath(__file__))
def b64(p):
    return base64.b64encode(open(os.path.join(root, p), 'rb').read()).decode('ascii')
anims = json.load(open(os.path.join(root, 'anims_slice.json')))
out = ['// generated - do not edit',
       'export const KNIGHT_B64 = "%s";' % b64('hero_c34.glb'),
       'export const BRUTE_B64 = "";',
       'export const HERO_B64 = KNIGHT_B64;',
       'export const ORC_B64 = BRUTE_B64;',
       'export const ANIMS = %s;' % json.dumps(anims, separators=(',', ':'))]
open(os.path.join(root, 'src', 'assets.js'), 'w').write('\n'.join(out))
print('assets.js', os.path.getsize(os.path.join(root, 'src', 'assets.js')))
