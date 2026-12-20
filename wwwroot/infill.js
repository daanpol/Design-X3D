import {grid,stl} from "./volume.mjs";
import {structureView} from "./structure-view.js";
import {readStl} from "./mesh.js";
import {extent} from "./surface-field.mjs";

const $=id=>document.getElementById(id);
const view=structureView($("part"),()=>{});
let input,source,g,filled,output,pair=false;
function status(text,warn=false){
  $("feedback").textContent=text;
  $("feedback").classList.toggle("warn",warn);
}
function display(){
  $("compare").disabled=$("save").disabled=!filled;
  $("compare").setAttribute("aria-pressed",pair);
  $("labels").hidden=!pair;
  $("stat").textContent=g.dims.map(v=>v.toFixed(2)).join(" × ")+" mm";
  view.surface(g,filled||source,!!filled,null,1,pair?{mesh:source}:null);
}
function reset(){
  filled=output=null;pair=false;
  $("cut").value=0;$("cut").oninput();
  display();
  status("Review the input shape and build the interior.");
}
function accept(bytes,name){
  if(bytes.byteLength>25000084||bytes.byteLength<134)throw Error("Choose an STL up to 500,000 triangles.");
  const mesh=readStl(bytes),dims=extent(mesh),origin=[Infinity,Infinity,Infinity];
  for(let i=0;i<mesh.positions.length;i++)origin[i%3]=Math.min(origin[i%3],mesh.positions[i]);
  if(!dims.every(v=>Number.isFinite(v)&&v>0))throw Error("Check the dimensions.");
  g={dims,origin,h:1};input=bytes;source=mesh;
  $("fileName").textContent=name;
  reset();view.reset();
}
function sample(){
  const box=grid([12,5,7],[0,0,0],6,()=>true);
  accept(stl(box,new Uint8Array(box.xyz.length).fill(1)),"72 mm block");
}
function lock(v){
  $("open").disabled=$("sample").disabled=$("inputs").disabled=v;
}
$("config").onsubmit=async e=>{
  e.preventDefault();reset();lock(true);status("PicoGK is sampling the interior…");
  try{
    const params=new URLSearchParams();
    for(const id of ["shell","period","wall","pitch"])params.set(id,$(id).value);
    const res=await fetch("/infill?"+params,{method:"POST",body:input,
      headers:{"Content-Type":"application/octet-stream","X-Design-Run":"1"}});
    if(!res.ok)throw Error(await res.json().catch(()=>"Check the geometry and dimensions."));
    const data=await res.arrayBuffer(),outer=new Uint8Array(input,84),part=new Uint8Array(data,84);
    if(data.byteLength<=input.byteLength||outer.some((v,i)=>part[i]!==v))throw Error("Input exterior mismatch.");
    filled=readStl(data);output=data;
    $("cut").value=45;$("cut").oninput();display();
    status("Exterior triangles unchanged · "+(+res.headers.get("X-Solid-Fraction")*100).toFixed(1)+"% of original volume retained. Review the shell and internal cavities.");
  }catch(err){status(err.message,true);}
  finally{lock(false);}
};
$("cut").oninput=()=>{view.cut(+$("cut").value/100);$("pct").textContent=$("cut").value+"%";};
$("compare").onclick=()=>{pair=!pair;display();};
$("fit").onclick=()=>view.reset();
$("inputs").oninput=reset;
$("open").onclick=()=>$("upload").click();
$("sample").onclick=sample;
$("upload").onchange=async()=>{
  const f=$("upload").files[0];$("upload").value="";
  if(!f)return;
  lock(true);
  try{
    if(f.size>25000084)throw Error("Choose a binary STL up to 500,000 triangles.");
    accept(await f.arrayBuffer(),f.name);
  }catch(e){status(e.message,true);}
  finally{lock(false);}
};
$("save").onclick=()=>{
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([output],{type:"model/stl"}));
  a.download="fixed-shape-gyroid.stl";a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
};
sample();
