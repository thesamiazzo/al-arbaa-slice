import os, shutil, sys
label = sys.argv[1] if len(sys.argv)>1 else 'v173 staged'
os.system('cd /workspace/build && python3 /workspace/arbaa-slice/mkhtml_slice.py >/dev/null && cp /downloads/slice/index.html /workspace/arbaa-slice/index.html')
patch=sys.argv[2] if len(sys.argv)>2 else '/workspace/build/patch.js'
outd=sys.argv[3] if len(sys.argv)>3 else 'out175c'
os.system('cd /workspace/build && rm -rf %s && python3 build.py /workspace/arbaa-slice %s --art /downloads/art-c491a403.js --artver 173 --patch %s >/dev/null' % (outd,outd,patch))
import sys
s=open('/workspace/build/%s/index.html' % outd,encoding='utf-8').read()
snd=open('/tmp/snd3.js',encoding='utf-8').read()
old='var LA=new nr,ri=window.__ui='
assert s.count(old)==1
s=s.replace(old,'var LA=window.__LA=new nr,ri=window.__ui=')
anchor='</script>'; i=s.find(anchor, s.find('window.__scene'))
cons=('\n<script>\n'+snd+'\n'
 '(function(){ if(!window.__LA||!window.__SNDMOD) return; var snd=new window.__SNDMOD.Sound(); window.__SND=snd;\n'
 ' var M=["windup","release","growl","hit","death","hurt","strike","footstep","pluck","victory","setMusicMode","setIntensity","bossPhase","init","tick"];\n'
 ' window.__CONS={methods:M.slice(),calls:{}};\n'
 ' for(var i=0;i<M.length;i++){(function(m){ window.__LA[m]=function(){ window.__CONS.calls[m]=(window.__CONS.calls[m]||0)+1; try{ return snd[m].apply(snd,arguments); }catch(e){ return undefined; } }; })(M[i]); }\n'
 '})();\n</script>\n')
s=s[:i+len(anchor)]+cons+s[i+len(anchor):]
s=s.replace("var STAMP = 'v173 staged';","var STAMP = '%s';"%label)
open('/workspace/build/%s/index.html' % outd,'w',encoding='utf-8').write(s)
print('consolidated build', len(s.encode('utf-8')), 'bytes, label', label)
