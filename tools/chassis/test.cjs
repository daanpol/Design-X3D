const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=require('node:url').pathToFileURL(path.resolve('docs/chassis/index.html')).href;
(async()=>{let b=await chromium.launch({channel:'chrome',headless:true});
try{for(const [width,height] of [[1450,900],[390,844]]){
 const p=await b.newPage({viewport:{width,height}});await p.goto(url);
 const v=p.locator('video');await v.evaluate(async v=>{v.muted=true;await v.play()});await p.waitForFunction(()=>document.querySelector('video').currentTime>.18,null,{timeout:10000});
 const n=await p.locator('button').count();assert.equal(n,9);
 for(let i=1;i<n;i++){await p.locator('button').nth(i).click();await p.locator('img').evaluate(i=>i.decode());assert.ok(await p.locator('img').isVisible());assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
 await p.getByRole('button',{name:'Film'}).click();assert.ok(await v.isVisible());assert.ok(await v.evaluate(v=>v.duration>26));console.log('Playback, gallery, width OK',width);await p.close();
}}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
