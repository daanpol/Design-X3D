// A two-foot bridge with an elevated load pad. Pass the exported STL through
// the same detector, voxeliser and contact setup as other user geometry.
import {binary} from "./boolean-solid.mjs";
import {readStl} from "./mesh.js";
import {detect} from "./interfaces.mjs";
import {voxelise} from "./volume.mjs";
import {conform} from "./elastic.mjs";
import Module from "./vendor/manifold/manifold.mjs";

export async function bridge(){
  const lib=await Module();lib.setup();
  const M=lib.Manifold,parts=[];
  const keep=x=>{parts.push(x);return x;};
  const box=(size,at)=>keep(keep(M.cube(size)).translate(at));
  try{
    let part=box([96,20,40],[0,0,0]);
    part=keep(part.subtract(box([56,24,10],[20,-2,-2])));
    part=keep(part.add(box([24,20,9],[36,0,39])));
    for(const x of [10,86]){
      const tool=keep(keep(keep(M.cylinder(24,4,4,96,true)).rotate([90,0,0])).translate([x,10,14]));
      part=keep(part.subtract(tool));
    }
    const source=binary(part.getMesh()),mesh=readStl(source),features=detect(mesh);
    const g=conform(voxelise(mesh,48));
    return {source,sourceName:"Bridge · two mounting bores",g,features,
      s:{material:"al",engine:"auto",marks:[],fixed:4,loaded:5,direction:4,force:1400,
         res:48,steps:16,fraction:.48,multigrid:true,extra:[{face:-1,direction:3,force:400,weight:1}]}};
  }finally{for(const t of parts.reverse())t.delete();}
}
