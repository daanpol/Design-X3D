const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs');
const out='docs/chassis/parts/screens';
const url=require('node:url').pathToFileURL(path.resolve('docs/chassis/parts/index.html')).href;
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch({channel:'chrome',headless:true});
 try {
 const p=await b.newPage({viewport:{width:1540,height:1010}});
 await p.goto(url);
 for(const id of ['VFL-Upper','VFR-Upright','GFL-Wheel','GFL-Coil','GFL-Caliper','J123','B0156','M085'].filter(()=>!process.argv.includes('--sheet'))){
  await p.goto(url+'#'+id);
  await p.waitForFunction(id=>document.querySelector('#code').textContent.startsWith(id)&&!document.querySelector('#loading').textContent,id);
  await p.screenshot({path:out+'/'+id+'.png'});
  if(id==='VFL-Upper'){
   await p.click('#locate');await p.screenshot({path:out+'/locator.png'});await p.click('#closeMap')
  }
 }
 const sheet=await b.newPage({viewport:{width:1560,height:940}});
 const src=id=>'data:image/png;base64,'+fs.readFileSync('.work/chassis/parts/'+id+'.png').toString('base64');
 await sheet.setContent('<style>*{box-sizing:border-box}body{margin:0;background:#0b141f;color:#f6fafc;padding:30px 42px;font:18px Segoe UI}header,section,footer{display:flex;justify-content:space-between;align-items:center}b{font-size:35px}small,em{font:17px Consolas;color:#73e2ce}main{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:22px}img{width:100%;display:block}section{margin-bottom:9px;white-space:nowrap}strong{font-size:21px}footer{margin-top:24px;color:#b1c6d6}i{color:#ff966d;font-style:normal}</style><header><b>NA / 01 &nbsp; Individual component tests</b><small>DESIGN X3D &nbsp; / &nbsp; 23 DEC 2026</small></header><main>'+
 [['VFL-Upper','Upper arm','Refine mesh'],['VFR-Upright','Upright','Combined solid'],['GFL-Wheel','Wheel','Refine mesh'],['J123','Bearing interface','Assumed patch'],['GFL-Caliper','Brake caliper','Pad load proxy'],['GFL-Coil','Coil spring','Outside linear range']].map(([id,t,s])=>'<div><section><strong>'+t+'</strong><em>'+s+'</em></section><img src="'+src(id)+'"></div>').join('')+'</main><footer><span>Each plot uses its own stress scale. All sections and loads are idealized.</span><i>Concept study only</i></footer>');
 await sheet.evaluate(()=>Promise.all(Array.from(document.images,img=>img.decode())));
 await sheet.screenshot({path:out+'/overview.png',fullPage:true})
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
