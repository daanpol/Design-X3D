// Screen recut binary STLs, or recheck just two of them on finer grids.
const {chromium}=require("playwright");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");

(async()=>{
  const [port,dir,pick]=process.argv.slice(2);
  const study=JSON.parse(fs.readFileSync(path.join(dir,"parts.json")));
  const ids=pick?[0,Number(pick)]:study.candidates.map(c=>c.id);
  const expected=ids.map(i=>study.candidates[i].summary.hash);
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    p.on("console",m=>{if(m.text().startsWith("H8"))console.log(m.text());});
    await p.exposeFunction("saveSamples",(i,k,xyz,values,v)=>{
      if(!ids.includes(i)||![0,1].includes(k))throw Error("Unexpected field");
      if(i===0&&k===0)fs.writeFileSync(path.join(dir,"h8-points.bin"),Buffer.from(new Float64Array(xyz.flat()).buffer));
      fs.writeFileSync(path.join(dir,"h8-"+i+"-"+k+".bin"),Buffer.from(new Float32Array([...values,...v]).buffer));
    });
    await p.goto("http://127.0.0.1:"+Number(port)+"/");
    await p.evaluate(()=>document.body.append(Object.assign(document.createElement("input"),{type:"file",multiple:true,id:"stls"})));
    await p.setInputFiles("#stls",ids.map(i=>path.join(dir,i+".stl")));
    const rows=await p.evaluate(async({ids,expected,plan,verify})=>{
      const {analyse}=await import("./seat-study.mjs"),{digest}=await import("./seat-record.mjs");
      const files=Array.from(document.querySelector("#stls").files);
      const cuts=[];
      for(const [j,f] of files.entries()){
        const bytes=await f.arrayBuffer();
        if(await digest(bytes)!==expected[j])throw Error("STL mismatch "+ids[j]);
        cuts.push({bytes});
      }
      const frames=verify?[{h:.65,origin:[.18,.24,.21]},{h:.5,origin:[.11,.12,.17]}]:
        [{h:.8,origin:[.07,.08,.04]},{h:.8,origin:[.32,.33,.29]}];
      const results=[];
      for(const frame of frames){
        let ref;
        const row=[];
        for(const [j,cut] of cuts.entries()){
          let k=0;
          const sample=frame.h===.5?(points,values,v)=>window.saveSamples(ids[j],k++,points,values,Array.from(v)):undefined;
          const {summary,reference}=await analyse(cut,plan,frame,false,ref,false,{sample});
          ref=reference;
          console.log("H8",ids[j],frame.h,summary.p95,summary.seatPeak,...summary.checks.map(c=>c.move));
          row.push({...summary,id:ids[j],hash:expected[j]});
        }
        results.push(row);
      }
      return results;
    },{ids,expected,plan:study.plan,verify:!!pick});
    for(const row of rows)for(const v of row){
      assert.deepEqual(v.contacts,row[0].contacts);
      assert.equal(v.points,row[0].points);
      assert.ok(v.checks.every(c=>c.relative<1e-5&&Number.isFinite(c.work)));
    }
    fs.writeFileSync(path.join(dir,pick?"check-"+pick+".json":"screen.json"),JSON.stringify(rows,null,2)+"\n");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
