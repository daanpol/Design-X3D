/** Pack two checked analysis reports and their H8 references into the read-only example. */
import fs from "node:fs";
import path from "node:path";
import {validateCheck} from "../wwwroot/trade-study.mjs";

const source=process.argv[2],out="wwwroot/convergence-arm";
const arms=[];
for(const part of ["start","final"]){
  const read=name=>JSON.parse(fs.readFileSync(path.join(source,part,name+".json")));
  const job=read("job"),grid=read("grid"),report=read("check");
  if(grid.hash!==job.hash)throw Error("Different solver inputs");
  validateCheck({...job,reference:grid.checks,refinement:"always"},report);
  const {layers,...detail}=report;
  const item={id:part,mass:grid.mass,checks:grid.checks,pitch:grid.pitch,
    independent:{...detail,meshKey:part}};
  fs.mkdirSync(out,{recursive:true});
  for(const [index,surface] of layers.entries())
    fs.writeFileSync(path.join(out,part+index+".bin"),Buffer.from(surface,"base64"));
  arms.push(item);
}
fs.writeFileSync(path.join(out,"results.json"),JSON.stringify(arms,null,2)+"\n");
