import {readFile,mkdir,writeFile} from "node:fs/promises";
import {digest,replay,record} from "../wwwroot/seat-record.mjs";
import {bearing} from "../wwwroot/seat-study.mjs";
import {diagnose,inspect,fit,patterns} from "../wwwroot/correct-seat.mjs";
import {cageObj} from "../wwwroot/wrap.mjs";
import {readStl} from "../wwwroot/mesh.js";

const dir=process.argv[2]||".work/fix25";
await mkdir(dir,{recursive:true});
const src=new URL("../wwwroot/examples/",import.meta.url);
const json=async name=>JSON.parse(await readFile(new URL(name+".json",src)));
const [{cage},run,report]=await Promise.all(["arm-cage","balance-run","compare"].map(json));
const {plan,transfer}=run,rec=report.parts[2];
const base=replay(cage,run.steps.at(-1)).cage;
const source=await inspect(base,plan,transfer);
if(source.summary.hash!==rec.hash)throw Error("Different source STL");
const data=await readFile(new URL("compare-local.bin",src));
if(await digest(data)!==rec.localDisplay.sha256)throw Error("Mismatched paired results");
let offset=readStl(source.cut.bytes).positions.length/3*2+5*rec.localDisplay.vertices;
function read(n=report.common){
  const v=new Float32Array(data.buffer,data.byteOffset+4*offset,n);offset+=n;return v;
}
const xyz=read(3*report.common),h=[read(),read()];
const hot=diagnose(bearing(plan),xyz,h.map(h8=>({h8,p2:read()})));
if(!hot.trigger)throw Error("No unresolved seat issue.");
console.log("Shoulder",hot.xyz,hot.peak,hot.gap);
const manifest={hot,source:rec.hash,transfer,plan,candidates:[],skipped:[]};
async function save(name,{summary,cut,cage}){
  const id=manifest.candidates.length;
  manifest.candidates.push({id,name,...record(base,{cage,summary})});
  await writeFile(dir+"/"+id+".stl",new Uint8Array(cut.bytes));
  await writeFile(dir+"/"+id+".obj",cageObj(cage,plan));
  await writeFile(dir+"/parts.json",JSON.stringify(manifest,null,2)+"\n");
  console.log(id,name,summary.mass,summary.moved,summary.travel);
}
await save("Before",{...source,cage:base});
for(const p of patterns){
  let proposal;
  try{proposal=await fit(base,plan,transfer,source,hot,p);}
  catch(e){manifest.skipped.push({name:p.name,reason:e.message});console.log(p.name,e.message);continue;}
  await save(p.name,proposal);
}
await writeFile(dir+"/parts.json",JSON.stringify(manifest,null,2)+"\n");
if(manifest.candidates.length===1)throw Error("All candidates rejected.");
