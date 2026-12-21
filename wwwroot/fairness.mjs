// Integral of unsigned normal turning over the triangle edges, divided by
// surface area. This is a geometric comparison at matching extraction pitch,
// not a tolerance check or a claim that the tessellated mesh is C2.
export function turning({positions:p,indices:t}){
  let area=0,bend=0,sharp=0;
  const normals=new Float64Array(t.length);
  const links=new Int32Array(t.length),head=new Int32Array(p.length/3).fill(-1);
  function edge(e,j,f){
    const u=t[e],v=t[j],a=Math.min(u,v),b=Math.max(u,v);
    for(let k=head[a];k>=0;k=links[k]){
      if(Math.max(t[k],t[k%3===2?k-2:k+1])!==b)continue;
      const at=k-k%3;
      const dot=normals[at]*normals[f]+normals[at+1]*normals[f+1]+normals[at+2]*normals[f+2];
      const angle=Math.acos(Math.max(-1,Math.min(1,dot)));
      const i=3*a,l=3*b;
      const length=Math.hypot(p[i]-p[l],p[i+1]-p[l+1],p[i+2]-p[l+2]);
      bend+=length*angle;
      if(angle>=Math.PI/6)sharp+=length;
      return;
    }
    links[e]=head[a];head[a]=e;
  }
  for(let f=0;f<t.length;f+=3){
    const i=3*t[f],j=3*t[f+1],k=3*t[f+2];
    const x=p[j]-p[i],y=p[j+1]-p[i+1],z=p[j+2]-p[i+2];
    const a=p[k]-p[i],b=p[k+1]-p[i+1],c=p[k+2]-p[i+2];
    const X=y*c-z*b,Y=z*a-x*c,Z=x*b-y*a;
    const length=Math.hypot(X,Y,Z);
    if(!(length>0))throw Error("Collapsed triangle on the exported surface.");
    area+=length/2;
    normals[f]=X/length;normals[f+1]=Y/length;normals[f+2]=Z/length;
    edge(f,f+1,f);edge(f+1,f+2,f);edge(f+2,f,f);
  }
  return {area,turn:bend/area,sharp};
}

// Intersect the actual exported facets with planes perpendicular to a
// confirmed bore axis. In each section cast 48 rays from the nominal centre.
export function inspectBore({positions:p,indices:t},b,depths=null,target=null){
  const [a,d,c]=b.axis,scale=Math.hypot(a,d);
  const u=scale>1e-10?[-d/scale,a/scale,0]:[1,0,0];
  const v=[d*u[2]-c*u[1],c*u[0]-a*u[2],a*u[1]-d*u[0]];
  const axial=new Float64Array(p.length/3),px=axial.slice(),py=axial.slice();
  for(let i=0,k=0;i<axial.length;i++,k+=3){
    const x=p[k]-b.center[0],y=p[k+1]-b.center[1],z=p[k+2]-b.center[2];
    axial[i]=a*x+d*y+c*z;px[i]=x*u[0]+y*u[1]+z*u[2];py[i]=x*v[0]+y*v[1]+z*v[2];
  }
  const rays=Array.from({length:48},(_,k)=>{
    const angle=(k+.137)*Math.PI/24;
    return [Math.cos(angle),Math.sin(angle)];
  });
  let low=Infinity,high=0,count=0,error=0;
  depths??=[.08,.29,.5,.71,.92].map(f=>b.low+f*(b.high-b.low));
  for(const depth of depths){
    const distances=new Float64Array(rays.length).fill(Infinity);
    for(let k=0;k<t.length;k+=3){
      let i=t[k],j=t[k+1],l=t[k+2];
      const A=axial[i]<depth,B=axial[j]<depth,C=axial[l]<depth;
      if(A===B&&A===C)continue;
      if(A===B)[i,l]=[l,i];
      else if(A===C)[i,j]=[j,i];
      const q=(depth-axial[i])/(axial[j]-axial[i]),r=(depth-axial[i])/(axial[l]-axial[i]);
      const x=px[i]+q*(px[j]-px[i]),y=py[i]+q*(py[j]-py[i]);
      const dx=px[i]+r*(px[l]-px[i])-x,dy=py[i]+r*(py[l]-py[i])-y;
      if(Math.max(Math.abs(x),Math.abs(y))>(b.feature?.diameter/2||b.radius)*1.5+Math.abs(dx)+Math.abs(dy))continue;
      for(let f=0;f<rays.length;f++){
        const [X,Y]=rays[f],det=X*dy-Y*dx;
        if(Math.abs(det)<1e-12)continue;
        const h=(x*Y-y*X)/det;
        if(h< -1e-8||h>1+1e-8)continue;
        const radius=(x*dy-y*dx)/det;
        if(radius>=0)distances[f]=Math.min(distances[f],radius);
      }
    }
    for(const [k,radius] of distances.entries()){
      if(!Number.isFinite(radius))continue;
      const desired=target?target(depth,(k+.137)/48):b.radius;
      error=Math.max(error,Math.abs(desired-radius));
      count++;low=Math.min(low,radius);high=Math.max(high,radius);
    }
  }
  return {radius:b.radius,count,low:count?low:null,high:count?high:null,
    error:count===depths.length*48?error:null};
}
