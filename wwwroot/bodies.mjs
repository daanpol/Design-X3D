// Closed solids of revolution, 300 mm long and 90 mm in diameter.
// Bias shifts the maximum section while preserving length, radius and volume.
export function fairing(bias=0){
  if(!Number.isFinite(bias)||Math.abs(bias)>.4)throw Error("Invalid section bias");
  const count=64, steps=80, triangles=2*count*(steps-1);
  const bytes=new ArrayBuffer(84+50*triangles), data=new DataView(bytes);
  data.setUint32(80,triangles,true);
  let offset=84;
  function vec(v){
    for(const x of v){data.setFloat32(offset,x,true);offset+=4;}
  }
  function face(a,b,c){
    const u=b.map((v,k)=>v-a[k]),v=c.map((x,k)=>x-a[k]);
    const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
    const length=Math.hypot(...n);
    vec(n.map(x=>x/length));vec(a);vec(b);vec(c);offset+=2;
  }
  function point(i,j){
    if(!i||i===steps)return [i===0?-150:150,0,0];
    const s=-Math.cos(i*Math.PI/steps), a=(j%count)*2*Math.PI/count;
    const r=45*Math.sqrt(1-s*s);
    return [150*(s+bias*(1-s*s)),r*Math.cos(a),r*Math.sin(a)];
  }
  for(let i=0;i<steps;i++)for(let j=0;j<count;j++){
    const a=point(i,j),b=point(i,j+1),c=point(i+1,j),d=point(i+1,j+1);
    if(i>0)face(a,b,c);
    if(i<steps-1)face(b,d,c);
  }
  return bytes;
}
