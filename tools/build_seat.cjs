// Regenerate a numerical reference run with the actual browser worker.
// Example: node tools/build_seat.cjs 5231 .work/reference
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const {chromium}=require("playwright");
(async()=>{
  const [port="5230",folder=".work/seat",dir="down"]=process.argv.slice(2);
  fs.mkdirSync(folder,{recursive:true});
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage();
    p.on("console",m=>{if(!m.text().includes("powerPreference"))console.log(m.text().slice(0,320));});
    await p.goto("http://127.0.0.1:"+Number(port)+"/");
    const transfer=process.argv[5]==="balance"?{budget:210,wall:1.2,pins:[],reverse:dir==="both"}:null;
    const stem=transfer?"balance":"seat";
    const result=await p.evaluate(async ({up,transfer})=>{
      const {example,machine}=await import("./machining.mjs");
      const {borePlan}=await import("./bores.mjs"),{record}=await import("./seat-record.mjs");
      const {features,cage}=await (await fetch("./examples/arm-cage.json")).json();
      const plan=borePlan(features,cage.pitch).map((b,i)=>machine(b,example("mounts")[i]));
      const worker=new Worker("./seat-worker.mjs",{type:"module"});
      const steps=[],rejected=[];
      window.fields=[];
      return new Promise((resolve,reject)=>{
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=({data})=>{
          if(data.error)reject(Error(data.error));
          if(data.progress)console.log(data.progress);
          if(data.step){
            const s=record(cage,data.step);
            console.log("Accepted",s.summary.i,s.summary.mass,s.summary.grids[0].p95,s.moved.length);
            steps.push(s);window.fields.push(data.step.stress);
          }
          if(data.rejected){console.log(data.rejected.reason);rejected.push(data.rejected);}
          if(data.done){worker.terminate();resolve({up,plan,steps,rejected,transfer});}
        };
        worker.postMessage({cage,plan,up,limit:3,transfer});
      });
    },{up:dir==="up",transfer});
    assert.ok(result.steps.length>1);
    for(const {summary:s} of result.steps){
      assert.ok(s.grids.every(g=>g.checks.length===(transfer?.reverse?3:2)&&g.checks.every(c=>c.relative<=.001)));
      assert.ok(s.bores.every(b=>b.ok));
      const data=await p.evaluate(async i=>{
        const blob=new Blob([window.fields[i]]);
        return await new Promise(resolve=>{
          const reader=new FileReader();reader.onload=()=>resolve(reader.result.split(",")[1]);reader.readAsDataURL(blob);
        });
      },s.i);
      fs.writeFileSync(path.join(folder,stem+"-"+s.i+".bin"),Buffer.from(data,"base64"));
    }
    fs.writeFileSync(path.join(folder,stem+"-run.json"),JSON.stringify(result)+"\n");
    console.log("Saved",result.steps.length,"verified states.");
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
