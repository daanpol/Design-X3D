import fs from "node:fs";
import Module from "../wwwroot/vendor/manifold/manifold.mjs";
import {binary} from "../wwwroot/boolean-solid.mjs";
import {readStl} from "../wwwroot/mesh.js";

const [folder,id]=process.argv.slice(2);
const {ports}=JSON.parse(fs.readFileSync(folder+"/parts.json"));
const {points}=JSON.parse(fs.readFileSync(folder+"/loads.json"));
const module=await Module();module.setup();
const {Mesh,Manifold}=module;
const data=fs.readFileSync(folder+"/blank"+id+".stl");
const {positions,indices}=readStl(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength));
let part=new Manifold(new Mesh({numProp:3,vertProperties:positions,triVerts:indices}));
if(part.status()!=="NoError")throw Error("Invalid blank");
for(const [k,[axis,r]] of Object.entries(ports)){
  const depth=({front:62,rear:62,spring:74,bar:80,ball:110})[k];
  const tool=Manifold.cylinder(depth,r,r,144,true).rotate([0,axis===0?90:0,0]).translate(points[k]);
  const result=part.subtract(tool);
  if(result.status()!=="NoError"||result.isEmpty()||result.volume()>=part.volume())
    throw Error("Cut failed "+k);
  if(!result.intersect(Manifold.cylinder(depth,.998*r,.998*r,144,true)
      .rotate([0,axis===0?90:0,0]).translate(points[k])).isEmpty())throw Error("Blocked "+k);
  tool.delete();part.delete();part=result;
}
fs.writeFileSync(folder+"/"+id+".stl",new Uint8Array(binary(part.getMesh())));
part.delete();
