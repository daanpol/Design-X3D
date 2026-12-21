const $=id=>document.getElementById(id);
const canvas=$("thermal"),ctx=canvas.getContext("2d");
const ramp=["#222b67","#1766ab","#20b4ce","#edeccb","#ffb14d","#e75624","#9e112d"];
const speedRamp=["#151b41","#205eaf","#21b7c5","#8ae29f","#f7df51"];
let index=2,velocity=false,vectors=true,list,current;
function sample(x,z){
  const k=3*(z*current.n+x),v=current.values;
  return [v[k],v[k+1],v[k+2]];
}
function draw(){
  const {n,values,history,hot,cold,ra,binary}=current;
  for(const b of $("designs").children)b.setAttribute("aria-pressed",+b.value===index);
  for(const [id,val] of [["temp",!velocity],["flow",velocity],["vectors",vectors]])$(id).setAttribute("aria-pressed",val);
  const colors=velocity?speedRamp:ramp;
  const max=velocity?Math.max(...Array.from({length:n*n},(_,j)=>Math.hypot(values[3*j+1],values[3*j+2]))):1;
  document.querySelector(".scale i").style.background="linear-gradient(90deg,"+colors.join(",")+")";
  $("low").textContent=velocity?"0":"−0.5";$("high").textContent=velocity?max.toPrecision(3):"+0.5";
  const bitmap=document.createElement("canvas");
  bitmap.width=bitmap.height=n;
  const c=bitmap.getContext("2d"),im=c.createImageData(n,n);
  const stops=colors.map(col=>[1,3,5].map(k=>parseInt(col.slice(k,k+2),16)));
  let fastest=0;
  for(let z=0;z<n;z++)for(let x=0;x<n;x++){
    const [t,u,w]=sample(x,z),speed=Math.hypot(u,w);
    fastest=Math.max(fastest,speed);
    const q=Math.max(0,Math.min(stops.length-1.00001,(velocity?speed/max:t+.5)*(stops.length-1))),i=Math.floor(q);
    const k=4*((n-z-1)*n+x);
    for(let j=0;j<3;j++)im.data[k+j]=stops[i][j]*(1-q+i)+stops[i+1][j]*(q-i);
    im.data[k+3]=255;
  }
  c.putImageData(im,0,0);
  const d=canvas.width;
  ctx.drawImage(bitmap,0,0,d,d);
  if(vectors){
    const step=Math.ceil(n/16);
    ctx.lineJoin="round";ctx.lineCap="round";
    for(let z=Math.floor(step/2);z<n;z+=step)for(let x=Math.floor(step/2);x<n;x+=step){
      const [,u,w]=sample(x,z),length=Math.hypot(u,w)/fastest;
      if(length<.025)continue;
      const L=step*d/n*.83*Math.sqrt(length),tip=Math.min(7,L*.4);
      ctx.save();ctx.translate((x+.5)*d/n,(n-z-.5)*d/n);ctx.rotate(Math.atan2(-w,u));
      ctx.beginPath();ctx.moveTo(-L/2,0);ctx.lineTo(L/2,0);ctx.lineTo(L/2-tip,tip*.65);ctx.moveTo(L/2,0);ctx.lineTo(L/2-tip,-tip*.65);
      ctx.lineWidth=4.5;ctx.strokeStyle="#0d273a95";ctx.stroke();
      ctx.lineWidth=2;ctx.strokeStyle="#fff";ctx.stroke();ctx.restore();
    }
  }
  $("mesh").textContent=n+"³ · "+(binary==="rheo-gpu"?"NVIDIA stdpar":"CUDA");
  $("headline").textContent=hot.toFixed(3);
  $("description").textContent=ra===1?"The temperature gradient is almost linear. The wall heat flow matches the conduction limit.":"Wall heat transfer is "+hot.toFixed(2)+" times the pure conduction reference for this enclosure.";
  $("readings").replaceChildren();
  for(const [key,value] of [["Hot wall Nu",hot.toFixed(6)],["Cold wall Nu",cold.toFixed(6)],["Cells",(n**3).toLocaleString("en-US")],["Prandtl number",current.pr],["Slice index",n/2+" / "+n]]){
    const k=document.createElement("dt"),v=document.createElement("dd");k.textContent=key;v.textContent=value;
    $("readings").append(k,v);
  }
  const end=history.at(-1)[0],hi=Math.max(...history.map(p=>p[1]),1.2)*1.05;
  const trace=history.map(([x,y])=>[35+278*x/end,87-78*y/hi].join(",")).join(" ");
  $("trendline").innerHTML='<path fill="none" stroke="#d4dfde" d="M35 9V87H313 M35 48H313"/><polyline fill="none" stroke="#007569" stroke-width="2.5" points="'+trace+'"/><text x="0" y="13">'+hi.toFixed(2)+'</text><text x="20" y="90">0</text><text x="35" y="103">0</text><text x="313" y="103" text-anchor="end">'+end.toLocaleString("en-US")+' steps</text>';
  $("historyText").textContent="The solver stopped when the relative change in hot-wall Nu fell below 5 × 10⁻⁷.";
  $("cursor").textContent="Hover or tap to inspect a cell";
}
canvas.onpointerdown=canvas.onpointermove=e=>{
  if(!current)return;
  const b=canvas.getBoundingClientRect(),n=current.n;
  const coord=f=>Math.max(0,Math.min(n-1,Math.floor(f*n)));
  const x=coord((e.clientX-b.left)/b.width),z=coord(1-(e.clientY-b.top)/b.height);
  const [t,u,w]=sample(x,z);
  $("cursor").textContent="x "+x+" · z "+z+"    T "+t.toFixed(3)+"    u "+u.toPrecision(3)+"    w "+w.toPrecision(3);
};
async function init(){
  const r=await fetch("examples/thermal.json");
  if(!r.ok)throw Error("Missing thermal results");
  list=(await r.json()).cases;
  current=list[index];
  for(const b of $("designs").children)b.onclick=()=>{index=+b.value;current=list[index];draw();};
  $("temp").onclick=()=>{velocity=false;draw();};
  $("flow").onclick=()=>{velocity=true;draw();};
  $("vectors").onclick=()=>{vectors=!vectors;draw();};
  $("csv").onclick=()=>{
    const rows=["x,z,T,u,w"];
    for(let z=0;z<current.n;z++)for(let x=0;x<current.n;x++)rows.push([x,z,...sample(x,z)].join(","));
    const a=document.createElement("a");
    a.href=URL.createObjectURL(new Blob([rows.join("\n")],{type:"text/csv"}));a.download="thermal-Ra"+current.ra+".csv";a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),10000);
  };
  draw();
}
init().catch(e=>{$("description").textContent=e.message;});
