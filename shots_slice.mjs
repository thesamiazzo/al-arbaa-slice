import puppeteer from 'puppeteer-core';
const out='/downloads/slice';
const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome',headless:'new',args:['--no-sandbox','--enable-unsafe-swiftshader','--use-angle=swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--mute-audio']});
const p = await b.newPage();
await p.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});
p.on('pageerror', e=>console.log('PAGEERROR', e.message));
p.on('console', async m=>{ let t=m.text(); try{ if(t.includes('JSHandle')){const a=[];for(const h of m.args())a.push(await h.evaluate(x=>String(x)));t=a.join(' ');} }catch(e){} if(!t.includes('404')) console.log('C',m.type(),t.slice(0,200)); });
await p.goto('http://127.0.0.1:8125/index.html?auto=1&shot=1',{waitUntil:'load',timeout:90000});
await p.waitForFunction('window.__ready===true',{timeout:90000});
await new Promise(r=>setTimeout(r,600));
const shots=[
 ['iso-a',{action:'Idle_Loop', time:0.9, hero:[0,1.4], enemy:[-1.1,0.3], camDist:8.4}],
 ['iso-b',{action:'Walk_Loop', time:0.5, hero:[0.4,1.0], enemy:[-1.1,0.3], camDist:8}],
 ['iso-c',{action:'Sword_Attack', time:0.45, hero:[0,0.7], enemy:[0.4,1.55], enemyAction:'Hit_Chest', camDist:7.2, sparks:true, sparkAt:[0.3,1.3,1.55]}],
];
for (const [n,cfg] of shots){
  const r = await p.evaluate(c=>window.__shot(c), cfg);
  await new Promise(r2=>setTimeout(r2,150));
  await p.screenshot({path:`${out}/${n}.png`});
  console.log(n, JSON.stringify(r));
}
await b.close();
