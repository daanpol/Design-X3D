// Verify saved, machined STL files independently of cage generation and
// the stored fields. Arguments are port, original, v0.22, v0.23 and output.
const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const [port,original,reinforced,final,out,samples]=process.argv.slice(2);
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    if(samples){
      fs.mkdirSync(samples,{recursive:true});
      let n=0;
      await p.exposeFunction("writeField",(points,values,surface)=>{
        if(n===0)fs.writeFileSync(samples+"/points.bin",Buffer.from(new Float64Array(points.flat()).buffer));
        fs.writeFileSync(samples+"/gpu"+n+".bin",Buffer.from(new Float32Array([...values,...surface]).buffer));
        n++;
      });
    }
    p.on("console",m=>{if(m.text().startsWith("{"))console.log(m.text());});
    await p.goto("http://127.0.0.1:"+Number(port)+"/");
    await p.evaluate(()=>document.body.append(Object.assign(document.createElement("input"),{type:"file",multiple:true,id:"stls"})));
    await p.setInputFiles("#stls",[original,reinforced,final]);
    const data=await p.evaluate(async ()=>{
      const {analyse}=await import("./seat-study.mjs"),{digest}=await import("./seat-record.mjs");
      const {readStl}=await import("./mesh.js"),{closedShell}=await import("./manifold.mjs");
      const [old,run]=await Promise.all(["seat","balance"].map(async n=>(await fetch("./examples/"+n+"-run.json")).json()));
      if(JSON.stringify(old.plan)!==JSON.stringify(run.plan))throw Error("Different machining plans.");
      const expected=[old.steps[0],old.steps.at(-1),run.steps.at(-1)];
      const files=[...document.querySelector("#stls").files];
      const cuts=[];
      for(const [i,file] of files.entries()){
        const bytes=await file.arrayBuffer(),hash=await digest(bytes);
        if(hash!==expected[i].summary.hash)throw Error("Unexpected STL at input "+(i+1));
        const mesh=readStl(bytes);
        const shell=closedShell(mesh.positions.length/3,mesh.indices);
        cuts.push({bytes,hash,shell});
      }
      const result={parts:cuts.map(({hash,shell},i)=>({label:["Original","v0.22","v0.23"][i],hash,shell})),plan:run.plan,grids:[]};
      for(const frame of [{h:.65,origin:[.18,.24,.21],name:"Check"},{h:.5,origin:[.11,.12,.17],name:"Fine check"}]){
        let ref;
        const cases=[];
        for(const [i,cut] of cuts.entries()){
          const sample=frame.h===.5&&window.writeField?
            (points,v,s)=>window.writeField(points,v,Array.from(s)):undefined;
          const {summary,reference}=await analyse(cut,run.plan,frame,false,ref,false,{sample});
          ref=reference;
          cases.push(summary);
          console.log(JSON.stringify({i,h:frame.h,cells:summary.cells,p95:summary.p95,seatPeak:summary.seatPeak,
            loads:summary.checks.map(q=>[q.peak,q.move,q.relative])}));
        }
        result.grids.push(cases);
      }
      return result;
    });
    for(const rows of data.grids){
      for(const row of rows){
        assert.deepEqual(row.contacts,rows[0].contacts);
        assert.equal(row.points,rows[0].points);
        assert.ok(row.checks.every(c=>c.relative<=.001));
      }
    }
    fs.writeFileSync(out,JSON.stringify(data,null,2)+"\n");
    console.log("Verified six independent STL solves with two load cases each.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
