const ramp=[[.12,.22,.52],[.04,.61,.86],[.1,.84,.71],[1,.85,.23],[.97,.23,.08]];
export function heat(t){
  const u=Math.max(0,Math.min(3.999,t*4)),i=Math.floor(u);
  return ramp[i].map((x,j)=>x+(ramp[i+1][j]-x)*(u-i));
}

// Keep the exact surface coordinates and index order. RGB is a display
// attribute. Include the numeric field in its own property for other tools.
export function ply(mesh,fields,mode,limit){
  const {positions:p,indices:ids}=mesh,n=p.length/3,values=fields[mode];
  const header=["ply","format binary_little_endian 1.0","comment Design X3D coordinates in mm",
    "element vertex "+n,"property float x","property float y","property float z",
    "property uchar red","property uchar green","property uchar blue"];
  if(values)header.push("property float "+(mode==="stress"?"stress_MPa":"motion_mm"));
  header.push("element face "+ids.length/3,"property list uchar uint vertex_indices","end_header","");
  const bytes=new TextEncoder().encode(header.join("\n"));
  const out=new DataView(new ArrayBuffer(bytes.length+n*(values?19:15)+13*ids.length/3));
  new Uint8Array(out.buffer).set(bytes);
  let k=bytes.length;
  const base=[.19,.74,.73];
  for(let i=0;i<n;i++){
    for(let j=0;j<3;j++,k+=4)out.setFloat32(k,p[3*i+j],true);
    const color=!values?base:Number.isFinite(values[i])?heat(values[i]/limit):[.51,.51,.51];
    for(const c of color)out.setUint8(k++,Math.round(255*c));
    if(values){out.setFloat32(k,values[i],true);k+=4;}
  }
  for(let i=0;i<ids.length;i+=3){
    out.setUint8(k++,3);
    for(let j=0;j<3;j++,k+=4)out.setUint32(k,ids[i+j],true);
  }
  return out.buffer;
}

// Sample the nearest solid cell in a 3×3×3 neighbourhood. The field is for
// display only. Numerical maxima and pass/fail use the full, unprojected solve.
export function projectField(mesh,g,stress,motion){
  const [nx,ny,nz]=g.dims,[ox,oy,oz]=g.origin,p=mesh.positions;
  const values={stress:new Float32Array(p.length/3),motion:new Float32Array(p.length/3),misses:0};
  for(let i=0;i<values.stress.length;i++){
    const x=(p[3*i]-ox)/g.h-.5,y=(p[3*i+1]-oy)/g.h-.5,z=(p[3*i+2]-oz)/g.h-.5;
    let dist=Infinity,index=-1;
    for(let k=Math.max(0,Math.round(z)-1);k<=Math.min(nz-1,Math.round(z)+1);k++)
      for(let j=Math.max(0,Math.round(y)-1);j<=Math.min(ny-1,Math.round(y)+1);j++)
        for(let l=Math.max(0,Math.round(x)-1);l<=Math.min(nx-1,Math.round(x)+1);l++){
          const cell=g.cells[l+nx*(j+ny*k)];
          if(cell<0)continue;
          const d=(l-x)**2+(j-y)**2+(k-z)**2;
          if(d<dist){dist=d;index=cell;}
        }
    if(index<0){values.misses++;values.stress[i]=values.motion[i]=NaN;}
    else{values.stress[i]=stress[index];values.motion[i]=motion[index];}
  }
  return values;
}
export function extent(mesh){
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(x=>-x);
  for(let i=0;i<mesh.positions.length;i++){
    const v=mesh.positions[i],k=i%3;
    lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);
  }
  return hi.map((x,k)=>x-lo[k]);
}
