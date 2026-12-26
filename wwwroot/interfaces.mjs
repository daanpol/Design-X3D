// Infer candidate interfaces directly from a triangulation. Plane boundary
// cycles supply circular rims even on a rotated part with no CAD feature tree.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const sub=(a,b)=>a.map((x,j)=>x-b[j]);
const add=(a,b,t)=>a.map((x,j)=>x+t*b[j]);
const cross=([x,y,z],[u,v,w])=>[y*w-z*v,z*u-x*w,x*v-y*u];
const norm=v=>Math.hypot(...v);
const unit=v=>v.map(x=>x/norm(v));
const coord=(p,i)=>[p[3*i],p[3*i+1],p[3*i+2]];
const basis=n=>{
  const u=unit(cross(n,Math.abs(n[0])<.9?[1,0,0]:[0,1,0]));
  return [u,cross(n,u)];
};
function fitCircle(pts,n){
  if(pts.length<9)return;
  const [u,v]=basis(n);
  const mid=pts.reduce((a,b)=>add(a,b,1/pts.length),[0,0,0]);
  const xy=pts.map(p=>[dot(sub(p,mid),u),dot(sub(p,mid),v)]);
  let a=0,b=0,c=0,d=0,e=0;
  for(const [x,y] of xy){
    a+=x*x;b+=x*y;c+=y*y;d+=x*(x*x+y*y)/2;e+=y*(x*x+y*y)/2;
  }
  const det=a*c-b*b;
  if(det<1e-10)return;
  const x=(d*c-e*b)/det,y=(e*a-d*b)/det;
  const center=add(add(mid,u,x),v,y);
  const radii=pts.map(p=>norm(sub(p,center)));
  const radius=radii.reduce((s,r)=>s+r,0)/pts.length;
  const error=Math.sqrt(radii.reduce((s,r)=>s+(r-radius)**2,0)/pts.length);
  if(error>.035*radius||radius<=0)return;
  const sectors=new Set(xy.map(([a,b])=>Math.floor(8*(Math.atan2(b-y,a-x)/Math.PI+1))));
  if(sectors.size<8)return;
  return {center,radius,error};
}

// Score a single-start helical component of radial deviation. This is a
// suggestion to protect the envelope, never a recovered thread specification.
export function threadCue(points,radius,length){
  if(points.length<80||length<=0)return null;
  let mean=0;
  for(const p of points)mean+=p[2]/points.length;
  let energy=0;
  for(const p of points)energy+=(p[2]-mean)**2;
  if(energy/points.length<(radius*.006)**2)return null;
  let best=.38,turns=0;
  for(let t=2.5;t<=Math.min(40,length*12);t+=.25)for(const sign of [-1,1]){
    let a=0,b=0;
    for(const [z,angle,r] of points){
      const theta=2*Math.PI*t*z/length+sign*angle;
      a+=(r-mean)*Math.cos(theta);b+=(r-mean)*Math.sin(theta);
    }
    const score=(a*a+b*b)/(energy*points.length);
    if(score>best){best=score;turns=t;}
  }
  return turns?{pitch:length/turns,score:best}:null;
}

export function detect(mesh){
  const {positions:p,indices:ids}=mesh,nv=p.length/3,planes=new Map();
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<p.length;i++){
    lo[i%3]=Math.min(lo[i%3],p[i]);hi[i%3]=Math.max(hi[i%3],p[i]);
  }
  const span=norm(sub(hi,lo)),origin=lo.map((x,j)=>(x+hi[j])/2);
  // Two passes keep only the largest plane families in the edge maps.
  function plane(i){
    const a=coord(p,ids[i]),b=coord(p,ids[i+1]),c=coord(p,ids[i+2]);
    const q=cross(sub(b,a),sub(c,a)),area=norm(q)/2;
    if(area===0)return;
    const axis=unit(q),d=dot(axis,sub(a,origin));
    return {key:axis.map(v=>Math.round(v*150)).join(",")+","+Math.round(600*d/span),axis,d,area};
  }
  for(let i=0;i<ids.length;i+=3){
    const f=plane(i);
    if(!f)continue;
    if(!planes.has(f.key))planes.set(f.key,{...f,area:0});
    planes.get(f.key).area+=f.area;
  }
  const top=[...planes.values()].sort((a,b)=>b.area-a.area).slice(0,20);
  for(const f of top)f.edges=new Map();
  for(let i=0;i<ids.length;i+=3){
    const f=planes.get(plane(i)?.key);
    if(!f?.edges)continue;
    for(let j=0;j<3;j++){
      const a=ids[i+j],b=ids[i+(j+1)%3],hash=Math.min(a,b)*nv+Math.max(a,b);
      if(f.edges.has(hash))f.edges.delete(hash);else f.edges.set(hash,[a,b]);
    }
  }
  const flat=[],rims=[];
  for(const f of top){
    const links=new Map(f.edges.values());
    const n=f.axis;
    if(f.area>span*span*.02)flat.push({type:"plane",name:"Mating plane candidate",center:add(origin,n,f.d),axis:n,area:f.area,on:false});
    while(links.size){
      const start=links.keys().next().value,pts=[];
      let j=start;
      while(links.has(j)){
        pts.push(coord(p,j));const next=links.get(j);links.delete(j);j=next;
      }
      if(j!==start||pts.length<9)continue;
      const circle=fitCircle(pts,n);
      if(!circle)continue;
      const c=circle.center;
      let signed=0;
      for(let i=0;i<pts.length;i++)signed+=dot(n,cross(sub(pts[i],c),sub(pts[(i+1)%pts.length],c)));
      if(signed<0)rims.push({...circle,axis:n});
    }
  }
  const holes=[];
  for(const rim of rims){
    const {center,axis,radius}=rim;
    const same=h=>Math.abs(dot(h.axis,axis))>.997&&norm(cross(sub(h.center,center),axis))<.045*Math.min(h.radius,radius);
    if(holes.some(same))continue;
    const group=rims.filter(same);
    const depth=group.map(r=>dot(sub(r.center,center),axis));
    let low=Math.min(...depth),high=Math.max(...depth);
    const outer=Math.max(...group.map(r=>r.radius)),inner=Math.min(...group.map(r=>r.radius));
    const stepped=outer>1.08*inner;
    const [u,v]=basis(axis),wall=[];
    // If only a mouth is visible, clip the inferred cylinder to nearby wall samples.
    if(group.length===1)low=-span;
    let bottom=0;
    const stride=Math.max(1,Math.floor(nv/120000));
    for(let i=0;i<nv;i+=stride){
      const q=sub(coord(p,i),center),z=dot(q,axis);
      if(z<low-1e-4||z>high+1e-4)continue;
      const x=dot(q,u),y=dot(q,v),r=Math.hypot(x,y);
      if(r<.75*inner||r>1.18*outer)continue;
      bottom=Math.min(bottom,z);
      if(wall.length<5000)wall.push([z,Math.atan2(y,x),r]);
    }
    if(group.length===1)low=bottom;
    if(high-low<.0005*span)continue;
    const thread=threadCue(wall,outer,high-low);
    const type=thread?"thread":stepped?"seat":"bore";
    holes.push({type,name:thread?"Thread candidate":stepped?"Stepped seat candidate":"Mounting bore",
      center,axis,low,high,radius:outer,inner,thread,on:true,
      through:group.some(r=>dot(r.axis,axis)<-.997)});
    if(holes.length===48)break;
  }
  return [...holes,...flat.slice(0,6)];
}

export function recognised(model){
  if(!model?.holes?.length)return [];
  const [x,y,axis]=model.axes,h=model.dimensions.height;
  return model.holes.map(b=>({
    type:"bore",name:"Recovered bore",center:add(add(model.base_mm,x,b.xy_mm[0]),y,b.xy_mm[1]),
    radius:model.dimensions[b.id]/2,axis,low:0,high:h,on:true,through:true
  }));
}

export function armFeatures(g){
  const y=g.dims[1]*g.h/2,mid=g.dims[2]*g.h/2;
  return [[13,-19,5.5],[13,19,5.5],[100,0,9]].map(([x,z,r])=>({
    type:"bore",name:"Mounting bore",center:[x,y,mid+z],radius:r,low:-y,high:y,axis:[0,1,0],on:true,through:true
  }));
}
export function protection(g,items){
  const mask=new Uint8Array(g.xyz.length),h=g.h;
  for(const f of items)if(f.on){
    const [a,b,c]=f.axis,base=sub(g.origin,f.center);
    for(let i=0;i<g.xyz.length;i++){
      const p=g.xyz[i],x=base[0]+(p[0]+.5)*h,y=base[1]+(p[1]+.5)*h,z=base[2]+(p[2]+.5)*h;
      const along=x*a+y*b+z*c;
      if(f.type==="plane"){
        // For a dimensioned pad, include cells intersecting its inner boundary.
        // Unlike a one-layer contact, its physical depth survives grid changes.
        if(f.padDepth ? along>=-h && along<f.padDepth+.5*h*(Math.abs(a)+Math.abs(b)+Math.abs(c))-1e-8 :
           Math.abs(along)<=1.05*h)mask[i]=1;
      }else if(along>=f.low-h&&along<=f.high+h&&x*x+y*y+z*z-along*along<=(f.radius+Math.max(1.15*h,.30*f.radius))**2)mask[i]=1;
    }
  }
  return mask;
}
