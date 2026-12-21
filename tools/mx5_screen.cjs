const fs=require("node:fs"),path=require("node:path"),{chromium}=require("playwright");
(async()=>{
  const [dir,port="5230",...picks]=process.argv.slice(2);
  const pitch=picks[0]?.startsWith("--pitch=")?Number(picks.shift().slice(8)):2.45;
  if(!(pitch>0&&Number.isFinite(pitch)))throw Error("Invalid grid pitch");
  const read=name=>JSON.parse(fs.readFileSync(path.join(dir,name+".json")));
  const {parts,ports,material}=read("parts"),study=read("loads");
  const {E,nu,density}=material||{E:69000,nu:.33,density:2700};
  const elastic={E,nu,density};
  const key=require("node:crypto").createHash("sha256").update(JSON.stringify([ports,study,elastic])).digest("hex");
  const fine=picks.length>0;
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    await p.route("**/wishbone-solve.mjs",r=>r.fulfill({path:path.resolve("wwwroot/wishbone-solve.mjs"),contentType:"text/javascript"}));
    await p.goto("http://127.0.0.1:"+Number(port)+"/");
    await p.evaluate(()=>document.body.append(Object.assign(document.createElement("input"),{type:"file",id:"arm"})));
    let id;
    await p.exposeFunction("saveField",(k,v)=>fs.writeFileSync(path.join(dir,"h"+id+"-"+k+".bin"),Buffer.from(new Float32Array(v).buffer)));
    for(const i of fine?picks.map(Number):parts.map((_,j)=>j)){
      id=i;
      const dest=path.join(dir,(fine?"gpu":"screen")+i+".json");
      if(fs.existsSync(dest)){
        const prev=JSON.parse(fs.readFileSync(dest));
        if(prev.hash===parts[i].hash&&prev.h===(fine?pitch:4.2)&&prev.inputs===key)continue;
      }
      await p.setInputFiles("#arm",path.join(dir,i+".stl"));
      const t=await p.evaluate(async({part,ports,study,fine,elastic,pitch})=>{
        const {run}=await import("./wishbone-solve.mjs");
        return run(await document.querySelector("#arm").files[0].arrayBuffer(),part,ports,study,
                   fine?pitch:4.2,fine?window.saveField:null,elastic);
      },{part:parts[i],ports,study,fine,elastic,pitch});
      t.inputs=key;
      console.log(i,t.solver,t.cells,t.counts,t.checks.map(c=>[c.move.toFixed(2),c.p95.toFixed(1),c.peak.toFixed(0)]));
      fs.writeFileSync(dest,JSON.stringify(t,null,2));
    }
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
