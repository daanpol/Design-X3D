// Rerun the example arm's exported start and finish under different sampling
// choices. Each pair shares a lattice and must match its own contact keys.
const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const stem=".work/"+(process.argv[3]||"cage-search")+"-";
  const {project}=JSON.parse(fs.readFileSync(stem+"study.json"));
  const run=project.runs[0],root=run.items.find(i=>i.wrap),final=run.items.at(-1);
  assert.ok(run.quick&&!run.edits&&final.reference===root.id);
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/studio.html?new=1");
    await p.evaluate(()=>{
      document.body.append(Object.assign(document.createElement("input"),{type:"file",multiple:true,id:"pairFiles"}));
    });
    await p.setInputFiles("#pairFiles",[stem+"parent.stl",stem+"wrapped.stl"]);
    p.on("console",e=>console.log(e.text().slice(0,480)));
    const result=await p.evaluate(async ({start,brief})=>{
      const {arm,model}=await import("./studio.mjs"),{sample}=await import("./volume.mjs");
      const {g,s}=model(arm(sample(48)),[],brief);
      const parts=await Promise.all([...document.querySelector("#pairFiles").files].map(f=>f.arrayBuffer()));
      const tests=[];
      for(const [scale,shift] of [[1.25,0],[1,.25],[.94,0]]){
        let keys;
        const frame={h:start.h*scale,origin:start.origin.map(x=>x+shift*start.h)};
        const pair=[];
        for(const bytes of parts){
          const worker=new Worker("structural-worker.js",{type:"module"});
          try{
            const r=await new Promise((resolve,reject)=>{
              worker.onerror=e=>reject(Error(e.message));
              worker.onmessage=({data})=>{
                if(data.error)reject(Error(data.error));
                if(data.verification)resolve(data);
              };
              worker.postMessage({s,g,bytes,verify:true,res:240,overlay:true,frame,keys});
            });
            keys=r.keys;pair.push(r.verification);
          }finally{worker.terminate();}
        }
        console.log(JSON.stringify({scale,shift,checks:pair.map(v=>v.checks.map(c=>[c.maxMove,c.peak])),contacts:pair[1].comparison}));
        tests.push({scale,shift,pair});
      }
      return tests;
    },{start:root.verification.frame,brief:run.brief});
    fs.writeFileSync(stem+"sensitivity.json",JSON.stringify(result,null,2));
    for(const {pair} of result){
      assert.ok(pair[1].comparison.every(c=>!c.added&&!c.removed));
      assert.ok(pair.every(r=>!r.missing&&r.checks.every(c=>c.relative<=.001)));
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
