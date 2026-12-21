// Geometric preferences for the density update. The actual stiffness,
// supports, forces, volume constraint and binary solve never use these weights.
export const families=[
  ["Arch","Crown","Inverted","Double bow","S-curve"],
  ["Fork","Early split","Late split","Wishbone","Y-junction"],
  ["Truss","Cross","Diamond","Warren","Double X"],
  ["Window","Oval","Twin ports","Three ports","Offset ports"],
  ["Rib","Spine","Twin rails","Flanges","Twisted web"]
];
const {abs,min,max,exp,cos,sin,PI}=Math;
export function direction(g,zones){
  // Use the largest separation between support and load centroids.
  // Choose the broader transverse dimension as the web.
  const ends=[1,2].map(bit=>{
    const a=[0,0,0];let n=0;
    for(let i=0;i<zones.length;i++)if(zones[i]&bit){
      for(let j=0;j<3;j++)a[j]+=g.xyz[i][j];
      n++;
    }
    return a.map(x=>x/(n||1));
  });
  const d=ends[1].map((x,i)=>x-ends[0][i]);
  const bySize=(a,b)=>g.dims[b]-g.dims[a];
  const [u,v,w]=[0,1,2].sort((a,b)=>abs(d[b])-abs(d[a])||bySize(a,b));
  return [u,...[v,w].sort(bySize),d[u]<0?-1:1];
}
function route(group,k,x,y,z){
  const band=(d,w=.21)=>exp(-((d/w)**2));
  const t=(x-.11)/.73;
  const h=abs(y),depth=abs(z);
  const a=sin(PI*t);
  // x runs from the fixture to the load. y and z range from -1 to 1.
  switch(group){
    case 0:{
      const line=[.55*a,-.55*a,.44*a+.12,.49*sin(2*PI*t)][k];
      return band((k===2?h:y)-line,.24);
    }
    case 1:{
      const reach=[.47,.76,.53,.38][k];
      const u=k===3?1-t:t;
      const branch=.64*max(0,1-u/reach)**(k===2?1.8:.64);
      return max(band(h-branch,.21),k===2 ? .95*band(h-.54,.16)*band(t-.62,.32) : 0);
    }
    case 2:{
      const rail=.63-.19*t;
      const q=abs(2*t-1);
      const brace=[h-.64*q,h-.57*(1-q),y-.5*cos(3*PI*t),h-.54*abs(cos(2*PI*t))][k];
      return max(band(brace,.17),.82*band(h-rail,.145));
    }
    case 3:{
      const count=[1,2,3,2][k];
      let r=10;
      for(let j=0;j<count;j++){
        const dy=y-(k===3 ? (j ? .22 : -.22) : 0);
        r=min(r,Math.hypot((t*count-j-.5)/.37,dy/(count===3 ? .32 : .43)));
      }
      return .45+.55*band(r-1.28,.31)-.94*max(0,min(1,(1.18-r)*3.5));
    }
    case 4:
      return [band(y,.33)*(.52+.65*depth),band(h-.37,.21),
        max(band(h-.61,.18),.83*band(z,.24)),band(y-.75*z*cos(PI*t),.27)][k];
    default:throw Error("Unknown family.");
  }
}

export function guide(g,zones,recipe,ancestor){
  const [u,v,w,sign]=direction(g,zones);
  const {group,k,child}=recipe;
  if(child!=null&&ancestor?.length!==zones.length)throw Error("The parent grid is unavailable.");
  const weights=new Float32Array(zones.length);
  for(let i=0;i<weights.length;i++){
    if(zones[i]){weights[i]=1;continue;}
    const pt=g.xyz[i],coord=j=>2*(pt[j]+.5)/g.dims[j]-1;
    const x=(1+sign*coord(u))*.5,y=coord(v),z=coord(w);
    const shape=route(group,k,x,y,z);
    let value=1.1*(shape-.46);
    if(child!=null){
      const warp=[.22,-.22,.29,-.29][child];
      const sweep=sin(PI*x);
      const yy=child<2?y+warp*sweep:y*(1+warp);
      const altered=route(group,k,x,yy,z);
      value=.32*value+.98*(altered-.46)+(ancestor[i] ? .24 : -.24)
        +warp*(child<2?1.55*y:1.55*(abs(z)-.4));
    }
    weights[i]=exp(value);
  }
  return weights;
}

// Jaccard distance on free material. A solid collar or a large fixed pad
// shared by every design cannot artificially reduce the measured distance.
export function distance(a,b,zones){
  if(a.length!==b.length||a.length!==zones.length)throw Error("Different design grids.");
  let changed=0,union=0;
  for(let i=0;i<a.length;i++)if(!zones[i]&&(a[i]||b[i])){
    union++;
    if(a[i]!==b[i])changed++;
  }
  return changed/(union||1);
}
export function designs(parent=null){
  if(parent)return ["Lower sweep","Upper sweep","Narrower","Wider"].map((name,child)=>({
    group:parent.group,k:parent.k,child,name:parent.name.split(" / ")[0]+" / "+name
  }));
  return families.flatMap((group,i)=>group.slice(1).map((name,k)=>({group:i,k,name})));
}

export function routes(run){
  return run.items.filter(r=>r.kind==="voxel"&&!r.error&&!r.duplicate);
}
export function galleryRows(run){
  return routes(run).map(base=>{
    const finishes=run.items.filter(i=>i.kind==="smooth"&&i.parent===base.id);
    const solid=finishes.find(i=>!i.reference);
    const eligible=finishes.filter(i=>i.checked&&!i.reasons.length).sort((a,b)=>a.mass-b.mass);
    return {base,solid,item:eligible[0]??(solid?.checked?solid:base)};
  });
}
export function buildRoute(base,h){
  return {kind:"smooth",recipe:base.recipe,parent:base.id,keep:base.keep,radius:h};
}
export function nextRoute(run,h){
  const plan=designs(run.from?.recipe);
  const seen=run.items.filter(x=>x.kind==="voxel").length;
  if(seen<plan.length)return {kind:"voxel",keep:run.brief.keep,recipe:plan[seen]};
  const open=galleryRows(run).find(x=>!x.solid);
  return open?buildRoute(open.base,h):null;
}

// Keep the first representative. The measured nearest distance and the
// rejected trial remain in the report even when a design is filtered out.
export function compareRoute(mask,zones,siblings,ancestor){
  let nearest=1,closest=null;
  for(const [id,other] of siblings){
    const d=distance(mask,other,zones);
    if(closest===null||d<nearest){nearest=d;closest=id;}
  }
  const fromParent=ancestor?distance(mask,ancestor,zones):null;
  const duplicate=ancestor?fromParent<.04||nearest<.05:nearest<.15;
  return {nearest:closest?nearest:null,closest,fromParent,duplicate};
}

// A pad inserts active cells in the middle of the compact array. Copy
// the parent through the shared lattice, never by compact element index.
export function alignParent(previous,mask,current){
  if(mask.length!==previous.xyz.length||previous.h!==current.h||
     previous.dims.some((n,k)=>current.dims[k]!==n||current.origin[k]!==previous.origin[k]))
    throw Error("The parent and current volume need the same lattice.");
  const mapped=new Uint8Array(current.xyz.length);
  for(let k=0;k<previous.cells.length;k++){
    const i=previous.cells[k],j=current.cells[k];
    if(i<0)continue;
    if(j<0)throw Error("The parent volume has lost cells. Start a new exploration.");
    mapped[j]=mask[i];
  }
  return mapped;
}
