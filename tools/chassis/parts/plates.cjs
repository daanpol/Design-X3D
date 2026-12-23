const {chromium}=require('playwright'),path=require('node:path');
const url=require('node:url').pathToFileURL(path.resolve('docs/chassis/parts/index.html')).href;
(async()=>{
 const b=await chromium.launch({channel:'chrome',headless:true});
 try {
 const p=await b.newPage({viewport:{width:1370,height:940},deviceScaleFactor:1.75});
 await p.goto(url);
 await p.addStyleTag({content:'.tools{display:none}.cap,.legend{font-size:19px;color:#fff}.legend i{width:53%}'});
 for(const id of ['VFL-Upper','VFR-Upright','GFL-Wheel','GFL-Coil','GFL-Caliper','J123','B0156','M085']){
  await p.goto(url+'#'+id);
  await p.waitForFunction(id=>document.querySelector('#code').textContent.startsWith(id)&&!document.querySelector('#loading').textContent,id);
  await p.locator('.viewport').screenshot({path:'.work/chassis/parts/'+id+'.png'})
 }
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
