import os
root=os.path.dirname(os.path.abspath(__file__))
bundle=open(os.path.join(root,'dist','slice.js')).read().replace('</script','<\\/script')
tpl=open(os.path.join(root,'template_slice.html')).read()
html=tpl.replace('__BUNDLE__',bundle)
os.makedirs('/downloads/slice',exist_ok=True)
open('/downloads/slice/index.html','w').write(html)
print('index.html',os.path.getsize('/downloads/slice/index.html'),'bytes')
