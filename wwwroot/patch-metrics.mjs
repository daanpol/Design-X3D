// Integrate a piecewise constant boundary field inside a ball in model
// coordinates. Adjacent tetrahedra supply the values for the boundary faces.
// Split each directed edge at circle crossings. Outside the disk use sector
// area, inside it use signed triangle area. Interior radial edges cancel.
function wedge(x,y,u,v,r2){
  const dx=u-x,dy=v-y,len2=dx*dx+dy*dy;
  if(!len2)return 0;
  const cross=x*v-y*u;
  const mid=-(x*dx+y*dy)/len2;
  const disc=(r2-cross*cross/len2)/len2;
  function arc(a,b){
    const ax=x+dx*a,ay=y+dy*a,bx=x+dx*b,by=y+dy*b;
    return r2*Math.atan2(ax*by-ay*bx,ax*bx+ay*by);
  }
  if(disc<=0)return arc(0,1);
  const reach=Math.sqrt(disc),a=Math.max(0,mid-reach),b=Math.min(1,mid+reach);
  if(a>=b)return arc(0,1);
  return (a?arc(0,a):0)+cross*(b-a)+(b<1?arc(b,1):0);
}

export function clipArea(p,i,j,k,[x,y,z],r){
  const ax=p[i]-x,ay=p[i+1]-y,az=p[i+2]-z;
  const bx=p[j]-x,by=p[j+1]-y,bz=p[j+2]-z;
  const cx=p[k]-x,cy=p[k+1]-y,cz=p[k+2]-z;
  if(Math.min(ax,bx,cx)>=r||Math.max(ax,bx,cx)<=-r||
     Math.min(ay,by,cy)>=r||Math.max(ay,by,cy)<=-r||
     Math.min(az,bz,cz)>=r||Math.max(az,bz,cz)<=-r)return 0;
  const dx=bx-ax,dy=by-ay,dz=bz-az,ex=cx-ax,ey=cy-ay,ez=cz-az;
  const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex;
  const twice=Math.hypot(nx,ny,nz);
  if(!twice)return 0;
  const h=(ax*nx+ay*ny+az*nz)/twice,r2=r*r-h*h;
  if(r2<=0)return 0;
  if(Math.max(ax*ax+ay*ay+az*az,bx*bx+by*by+bz*bz,cx*cx+cy*cy+cz*cz)<=r*r)return twice/2;
  // Plane origin is the projection of the ball centre. AB is the first axis.
  const length=Math.hypot(dx,dy,dz);
  const u=(ax*dx+ay*dy+az*dz)/length;
  const v=((dy*az-dz*ay)*nx+(dz*ax-dx*az)*ny+(dx*ay-dy*ax)*nz)/(twice*length);
  const s=u+(dx*ex+dy*ey+dz*ez)/length,t=v+twice/length;
  const area=wedge(u,v,u+length,v,r2)+wedge(u+length,v,s,t,r2)+wedge(s,t,u,v,r2);
  return area<=1e-12*Math.min(twice,r2)?0:Math.min(twice,area)/2;
}

export function measure({coords,ids,fields,nf},lc,center,radius,threshold=0){
  if(!(radius>0&&Number.isFinite(radius)&&center?.length===3&&center.every(Number.isFinite))||
    !Number.isFinite(threshold)||threshold<0||!Number.isInteger(lc)||lc<0||nf*(lc+1)>fields.length)
    throw Error("Invalid probe settings.");
  const weights=[];
  let area=0,total=0,above=0;
  for(let f=0;f<nf;f++){
    const a=clipArea(coords,3*ids[3*f],3*ids[3*f+1],3*ids[3*f+2],center,radius);
    if(!(a>0))continue;
    const value=fields[lc*nf+f];
    if(!Number.isFinite(value)||value<0)throw Error("Invalid stress sample.");
    weights.push([value,a]);area+=a;total+=a*value;
    if(value>threshold)above+=a;
  }
  if(!area)return {area:0,faces:0,mean:null,p95:null,max:null,above:null};
  weights.sort((a,b)=>a[0]-b[0]);
  let sum=0;
  const p95=weights.find(([,a])=>(sum+=a)>=.95*area)[0];
  return {area,faces:weights.length,mean:total/area,p95,max:weights.at(-1)[0],above};
}

export function change(a,b){
  return Number.isFinite(a)&&a>0&&Number.isFinite(b)?100*(b/a-1):null;
}

// Density is a warning about how the two surfaces were sampled. Counting
// clipped triangles cannot establish convergence or quantify discretization error.
export function samplingNote(a,b){
  if(!(a?.area>0&&b?.area>0&&a.faces>0&&b.faces>0))return "";
  const ratio=a.faces*b.area/(b.faces*a.area);
  if(Math.max(ratio,1/ratio)<2)return "";
  return "Uneven refinement · "+a.faces+" vs "+b.faces+" intersected triangles. "+
    "Compare at similar local mesh density before judging a stress change.";
}

// The same probe centre stays fixed for every pass. Only the displayed
// mesh changes. Candidate peak sites come from the complete volume solve.
export function peakSites(pair,lc,h){
  const sites=[];
  for(const [i,row] of pair.entries()){
    const check=row.independent.checks[lc];
    sites.push({name:(i?"B":"A")+" peak",p:check.peakAt});
  }
  for(const [i,row] of pair.entries()){
    const c=row.independent.checks[lc];
    const points=[...(c.sites??[]),row.checks[lc].peakAt];
    for(const [j,p] of points.entries()){
      if(p&&sites.every(s=>Math.hypot(...p.map((x,k)=>x-s.p[k]))>h/2))
        sites.push({name:(i?"B":"A")+(j===points.length-1?" H8 peak":" P2 site "+(j+1)),p});
    }
  }
  return sites;
}

// Rank the solver's reported locations by the change in local maximum,
// leaving empty regions at the bottom. No interpolation between designs.
export function rankSites(layers,lc,sites,r){
  return sites.map((site,index)=>{
    const [a,b]=layers.map(layer=>measure(layer,lc,site.p,r));
    const gain=a.area&&b.area?b.max-a.max:null;
    return {index,site,a,b,gain};
  }).sort((a,b)=>(b.gain??-Infinity)-(a.gain??-Infinity)||a.index-b.index);
}

export function paired(a,b){
  const A=a?.independent,B=b?.independent;
  if(!A?.meshKey||!B?.meshKey||!A.convergence||!B.convergence)return false;
  return A.convergence.limits.shift===B.convergence.limits.shift&&
    A.checks.length===B.checks.length&&A.checks.every((c,i)=>
      [B.checks[i],a.checks?.[i],b.checks?.[i]].every(d=>d?.force===c.force&&d.direction===c.direction));
}
