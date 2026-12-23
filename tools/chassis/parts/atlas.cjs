// Export the uncut peak view for every record, in the same orientation as the inspector.
const {chromium}=require('playwright'),path=require('node:path'),fs=require('node:fs');
const out='.work/chassis/parts/cards';
const url=require('node:url').pathToFileURL(path.resolve('docs/chassis/parts/index.html')).href;
(async()=>{
 fs.mkdirSync(out,{recursive:true});
 const b=await chromium.launch({channel:'chrome',headless:true});
 try {
 const p=await b.newPage({viewport:{width:1250,height:800}});
 await p.goto(url);await p.waitForFunction(()=>!!shape);
 await p.addStyleTag({content:'.viewport{width:434px;height:268px}'});
 const total=await p.evaluate(()=>rows.length);
 for(let start=0;start<total;start+=25){
   const list=await p.evaluate(async i=>{
    const a=[],c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true});
    c.width=432;c.height=266;
    for(const row of rows.slice(i,i+25)){
      await load(row,true);if(!shape)throw Error('Missing '+row.id);
      g.fillStyle='#13222f';g.fillRect(0,0,c.width,c.height);g.drawImage(canvas,0,0,c.width,c.height);
      a.push([row.id,c.toDataURL('image/jpeg',.84).split(',')[1]]);
    }
    return a
   },start);
   for(const [k,v] of list)fs.writeFileSync(out+'/'+k+'.jpg',Buffer.from(v,'base64'));
   if(start%250===0)console.log(start,list[0][0]);
 }
 console.log(total,'cards')
 }finally{await b.close()}
})().catch(err=>{console.error(err);process.exitCode=1})
