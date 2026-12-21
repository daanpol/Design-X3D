const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    await p.goto("http://127.0.0.1:"+Number(process.argv[2]||5230)+"/");
    const stem=process.argv[3]==="balance"?"balance":"seat";
    const result=await p.evaluate(async stem=>{
      const {replay,digest}=await import("./seat-record.mjs"),{analyse,finish}=await import("./seat-study.mjs");
      const {steps,plan,up,transfer}=await (await fetch("./examples/"+stem+"-run.json")).json();
      const {cage}=await (await fetch("./examples/arm-cage.json")).json();
      let ref;
      const pair=[];
      for(const row of [steps[0],steps.at(-1)]){
        const cut=await finish(replay(cage,row).cage,plan);
        if(await digest(cut.bytes)!==row.summary.hash)throw Error("Geometry differs.");
        const res=await analyse(cut,plan,{h:.65,origin:[.18,.24,.21],name:"Holdout"},up,ref,false,{reverse:transfer?.reverse});
        ref=res.reference;
        pair.push(res.summary);
      }
      return pair;
    },stem);
    fs.mkdirSync(".work",{recursive:true});
    fs.writeFileSync(".work/"+stem+"-holdout.json",JSON.stringify(result,null,2));
    console.log(JSON.stringify(result.map(g=>[g.cells,g.contacts,g.p95,g.seatPeak,g.checks.map(c=>[c.move,c.relative])])));
    assert.ok(result[0].p95>result[1].p95&&result[0].seatPeak>result[1].seatPeak);
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
