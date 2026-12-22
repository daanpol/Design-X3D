import {opposite} from "./organic.mjs";
import {direction,propose} from "./cage-search.mjs";

export const families=[
  ["ribs","Load-path ribs","Raise narrow ridges along stressed routes between loaded and fixed patches."],
  ["taper","Graded thickness","Thicken paired walls gradually around high demand."],
  ["fillet","Variable fillets","Fill inside bends with a larger target radius at higher stress."],
  ["bend","Local cage bend","Move opposite walls together toward the more stressed side."],
  ["transfer","Redistribution","Trim low-demand material and reassign it to highly stressed areas."]
];
const sub=(a,b)=>a.map((v,k)=>v-b[k]);
const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0);
const length=x=>Math.hypot(...x);
const clamp=x=>Math.max(0,Math.min(1,x));
const average=points=>[0,1,2].map(k=>points.reduce((s,p)=>s+p[k],0)/points.length);

// Routes lie on the control mesh. Edge costs favour high stress without
// jumping across holes. These paths are heuristics, not principal stresses.
export function routes(p,near,hot,patches){
  const paths=[];
  function closest(point){
    let best=Infinity,index=0;
    for(const [i,v] of p.entries()){
      const d=length(sub(v,point));
      if(d<best){best=d;index=i;}
    }
    return index;
  }
  const ends=faces=>{
    const center=average(faces);
    const far=q=>faces.reduce((a,b)=>length(sub(a.slice(0,3),q))>=length(sub(b.slice(0,3),q))?a:b).slice(0,3);
    const u=far(center),v=far(u);
    return [...new Set([closest(u),closest(v)])];
  };
  const goals=ends(patches[0]);
  for(const start of new Set(patches.slice(1).flatMap(ends))){
    const distance=new Float64Array(p.length).fill(Infinity);
    const prev=new Int32Array(p.length).fill(-1),heap=[];
    function push(id,cost){
      let j=heap.length;
      while(j&&heap[(j-1)>>1][1]>cost){heap[j]=heap[(j-1)>>1];j=(j-1)>>1;}
      heap[j]=[id,cost];distance[id]=cost;
    }
    push(start,0);
    while(heap.length){
      const [i,cost]=heap[0],last=heap.pop();
      if(heap.length){
        let j=0;
        while(2*j+1<heap.length){
          let k=j*2+1;
          if(k+1<heap.length&&heap[k+1][1]<heap[k][1])k++;
          if(heap[k][1]>=last[1])break;
          heap[j]=heap[k];j=k;
        }
        heap[j]=last;
      }
      if(cost!==distance[i])continue;
      for(const j of near[i]){
        const d=cost+length(sub(p[i],p[j]))/(.35+.5*(hot[i]+hot[j]));
        if(d<distance[j]){prev[j]=i;push(j,d);}
      }
    }
    for(const end of goals){
      if(prev[end]<0)continue;
      const path=[];
      for(let j=end;j>=0;j=prev[j])path.push(j);
      paths.push(path);
    }
  }
  if(!paths.length)throw Error("No connected control path between fixtures.");
  return paths;
}

export function bufferLocks({free,near}){
  for(let pass=0;pass<2;pass++){
    const prev=free.slice();
    free.forEach((v,i)=>{free[i]=Math.min(v,...near[i].map(j=>prev[j]));});
  }
}

export function sculptField(cage,family,f,patches){
  const {points:p,pitch:h}=cage,{near,normals:n,free,demand,weights}=f;
  bufferLocks(f);
  const blur=(values,count)=>{
    for(let k=0;k<count;k++)values=values.map((v,i)=>
      .5*v+.5*near[i].reduce((sum,j)=>sum+values[j],0)/near[i].length);
    return values;
  };
  const hot=demand.map((d,i)=>Number.isFinite(d)?clamp(.5+d*.55):0);
  const pairs=opposite(cage,n),audit={};
  let offset;
  if(family==="ribs"){
    const paths=routes(p,near,hot,patches);
    const ridge=p.map(()=>0);
    for(const path of paths)for(const i of path)ridge[i]=1;
    audit.paths=paths.length;
    offset=blur(ridge,2).map((w,i)=>Math.min(.39,w*(.47+.35*hot[i])));
  }else if(family==="taper"){
    const thick=blur(hot,7);
    offset=thick.map((v,i)=>.37*Math.max(v,thick[pairs[i]]??0)**1.5);
  }else if(family==="fillet"){
    // With equal tangent offsets and change in direction theta, a circular
    // fillet fills R*(sec(theta/2)-1) along the interior angle bisector.
    audit.targetRadii=[.6*h,2.4*h];
    const fill=p.map((v,i)=>{
      let growth=0;
      for(const j of near[i])for(const k of near[i]){
        if(j>=k)continue;
        const a=sub(p[j],v),b=sub(p[k],v);
        const la=length(a),lb=length(b);
        const cos=dot(a,b)/(la*lb);
        if(cos>=-.45||dot(n[i],a)/la+dot(n[i],b)/lb<=.04)continue;
        const tangent=Math.sqrt((1+cos)/(1-cos));
        const radius=Math.min(.6+1.8*hot[i],.8*Math.min(la,lb)/(h*tangent));
        growth=Math.max(growth,radius*(Math.sqrt(1+tangent*tangent)-1));
      }
      return Math.min(.38,growth);
    });
    offset=blur(fill,1);
  }else if(family==="bend"){
    const bias=hot.map((d,i)=>{
      const j=pairs[i];
      return j>=0&&free[j]?Math.max(-.32,Math.min(.32,.68*(d-hot[j]))):0;
    });
    offset=blur(bias,2);
  }else if(family==="transfer"){
    const q=blur(hot,3);
    const area=free.reduce((s,x,i)=>s+x*weights[i],0);
    if(!(area>0))throw Error("The control cage is locked.");
    const mean=q.reduce((s,v,i)=>s+free[i]*v*weights[i],0)/area;
    offset=q.map(d=>.63*(d-mean)-.028);
  }else throw Error("Unknown shape family.");
  f.offset=offset;
  limitShrink(cage,f,pairs);
  return audit;
}

export function limitShrink(cage,f,pairs=opposite(cage,f.normals)){
  const {points:p,pitch:h}=cage,{free,offset}=f;
  // Limit inward travel where opposing walls are already very close.
  for(const [i,j] of pairs.entries()){
    if(j<i)continue;
    const shrink=-Math.min(0,offset[i]*free[i])-Math.min(0,offset[j]*free[j]);
    const limit=Math.max(0,length(sub(p[i],p[j]))/h-1.6);
    if(shrink<=limit)continue;
    for(const id of [i,j])if(offset[id]<0)offset[id]*=limit/shrink;
  }
}

export function alternative({m,cage,mesh,stress,origin,family,patches}){
  const field=direction(m,cage,mesh,stress,origin);
  const audit=sculptField(cage,family,field,patches);
  const result=propose(cage,origin,field);
  Object.assign(result.audit,audit);
  return result;
}
