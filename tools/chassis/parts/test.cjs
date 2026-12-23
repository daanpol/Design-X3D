const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
const url=require('node:url').pathToFileURL(path.resolve('docs/chassis/parts/index.html')).href;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const [width,height] of [[1520,970],[390,844]]){
  const p=await b.newPage({viewport:{width,height}}),errors=[];
  p.setDefaultTimeout(7500);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  p.on('console',m=>{if(m.type()==='error')console.error(m.text())});
  async function check(id,n){
   await p.waitForFunction(id=>document.querySelector('#code').textContent.startsWith(id)&&!document.querySelector('#loading').textContent&&document.querySelector('#plot').style.visibility==='visible',id);
   assert.equal(await p.locator('.case').count(),n);
   const pixelCount=await p.evaluate(()=>{
     const c=document.querySelector('#plot'),box=document.createElement('canvas');
     box.width=box.height=128;
     const ctx=box.getContext('2d');ctx.drawImage(c,0,0,128,128);
     return ctx.getImageData(0,0,128,128).data.filter((x,i)=>i%4===3&&x).length
   });
   assert.ok(pixelCount>10,id+' blank');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+id);
   console.log(id,width,pixelCount,await p.locator('#max').innerText())
  }
  await p.goto(url);await check('VFL-Upper',12);
  await p.screenshot({path:'.work/chassis/parts/inspector-'+width+'.png',fullPage:width===390});
  await p.click('#locate');assert.equal(await p.locator('#plan circle').count(),154);
  assert.equal(await p.locator('#plan rect').count(),4);
  if(width>1400)await p.screenshot({path:'.work/chassis/parts/location.png'});
  await p.locator('[data-pick="GFL-Wheel"]').dispatchEvent('click');await check('GFL-Wheel',11);
  await p.goto(url+'#VFL-Upper');await check('VFL-Upper',12);
  const rect=await p.locator('#plot').boundingBox();
  await p.mouse.move(rect.x+110,rect.y+98);await p.mouse.down();await p.mouse.move(rect.x+155,rect.y+122);await p.mouse.up();
  await p.click('#cut');assert.equal(await p.getAttribute('#cut','aria-pressed'),'true');await p.click('#reset');
  await p.locator('.case').nth(1).click();assert.ok(await p.locator('.case').nth(1).evaluate(e=>e.classList.contains('active')));
  await p.click('#worst');await check('VFL-Upper',12);
  for(const [k,id] of [['Member','M085'],['Joint','J048'],['Gear','GFL-Wheel'],['Gear','GFR-Coil'],['Gear','GRR-Caliper'],['Fixture','B0156'],['Fixture','B0000'],['Fixture','B1314']]){
   await p.click('[data-kind="'+k+'"]');await p.fill('#search',id);
   await p.click('[data-id="'+id+'"]');await check(id,k==='Fixture'?3:k==='Gear'?11:12);
   if(width>1400&&id==='GFL-Wheel')await p.screenshot({path:'.work/chassis/parts/wheel.png'})
  }
  await p.selectOption('#sort','hot');await p.fill('#search','');assert.equal(await p.locator('.row').count(),1978);
  await p.click('#locate');assert.equal(await p.locator('#plan circle').count(),156);await p.click('#closeMap');
  await p.goto(url+'#J123');await check('J123',12);
  assert.deepEqual(errors,[]);await p.close();
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
