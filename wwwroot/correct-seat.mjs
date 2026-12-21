import {bearing,finish} from "./seat-study.mjs";
import {vertexNormals} from "./wrap.mjs";
import {propose} from "./cage-search.mjs";
import {wallRings,inspectStock} from "./redistribute.mjs";
import {digest,displacements} from "./seat-record.mjs";

const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
const bins=72;
const phase=(a,c)=>((Math.atan2(c,a)/(2*Math.PI)+1)%1)*bins;

// Local P2 and H8 results are sampled at the same physical points.
// Detect the governing load and identify whether the peak touches the seat step.
export function diagnose(b,xyz,fields){
  const n=xyz.length/3;
  if(!Number.isInteger(n)||!fields.length||!xyz.every(Number.isFinite))throw Error("Invalid probe set");
  const cases=fields.map(({p2,h8},k)=>{
    if(!n||p2.length!==n||h8.length!==n)throw Error("Missing paired stress samples");
    const envelope=Array(bins).fill(0);
    let at=0;
    for(let i=0;i<n;i++){
      if(!Number.isFinite(p2[i]+h8[i])||Math.min(p2[i],h8[i])<0)throw Error("Invalid stress");
      if(p2[i]>p2[at])at=i;
      const x=xyz[3*i]-b.x,z=xyz[3*i+2]-b.z;
      const y=(xyz[3*i+1]-b.y)*b.sign;
      if(Math.abs(y-b.D)<1.5&&Math.abs(Math.hypot(x,z)-b.R)<1.5){
        const bin=Math.floor(phase(x,z))%bins;
        envelope[bin]=Math.max(envelope[bin],p2[i]);
      }
    }
    const p=Array.from(xyz.slice(3*at,3*at+3)),r=Math.hypot(p[0]-b.x,p[2]-b.z);
    const distance=Math.hypot(r-b.R,(p[1]-b.y)*b.sign-b.D);
    const peak=p2[at],voxel=h8[at];
    return {k,peak,voxel,xyz:p,distance,envelope,gap:peak/voxel-1};
  });
  const hot=cases.reduce((a,c)=>c.peak>a.peak?c:a);
  return {...hot,trigger:hot.voxel>0&&hot.gap>.1&&hot.distance<.65};
}

export const patterns=[
  {name:"Shoulder",width:4.6,offset:0,blur:4,web:0},
  {name:"Front rim",width:5.8,offset:-4,blur:5,web:0},
  {name:"Flanks",width:6.4,offset:-2,blur:4,web:.6},
  {name:"Deep collar",width:8,offset:2,blur:6,web:.24}
];

// The cylindrical gauge has a square corner. A positive root radius would
// enter its envelope. Blend the outside instead, keeping the cutters fixed.
export function correctionField(base,b,hot,pattern,pins){
  if(!hot.trigger)throw Error("No unresolved shoulder concentration.");
  const normals=vertexNormals(base.points,base.faces);
  const energy=hot.envelope.map((v,i)=>hot.envelope.reduce((s,q,j)=>{
    const d=Math.min(Math.abs(i-j),bins-Math.abs(i-j));
    return s+(q/hot.peak)**3*Math.exp(-.5*(d/pattern.blur)**2);
  },0));
  const high=Math.max(...energy);
  const field=base.points.map((p,i)=>{
    const x=p[0]-b.x,z=p[2]-b.z,r=Math.hypot(x,z),depth=(p[1]-b.y)*b.sign;
    const t=phase(x,z)-.5+bins,k=Math.floor(t);
    const demand=((1-t+k)*energy[k%bins]+(t-k)*energy[(k+1)%bins])/high;
    const radial=smooth((r-b.R+.5)/2.8)*smooth((b.R+15-r)/9);
    const axial=Math.exp(-.5*((depth-b.D-pattern.offset)/pattern.width)**2);
    const outside=smooth(((normals[i][0]*x+normals[i][2]*z)/r+.25)/.8);
    const side=1+pattern.web*Math.abs(x)/Math.max(r,1);
    let free=1;
    for(const pin of pins){
      const dist=Math.hypot(...p.map((a,j)=>a-pin.center[j]))-pin.radius;
      free*=smooth(dist/base.pitch-6.5);
    }
    return r>b.R-.5?demand*side*radial*axial*outside*free:0;
  });
  const peak=Math.max(...field);
  if(!(peak>.01))throw Error("Locked patches prevent a correction.");
  return field.map(x=>x/peak);
}

export function displace(base,field,travel){
  const demand=field.map(x=>x*travel/base.pitch),free=field.map(x=>x>.0001?1:0);
  let current=base;
  const repeats=Math.ceil(travel/(.39*base.pitch));
  const normals=vertexNormals(base.points,base.faces);
  for(let i=0;i<repeats;i++){
    current=propose(current,current,{normals,demand,free,lap:free},{gain:1/repeats,trim:0,fair:0}).cage;
  }
  return current;
}

export async function inspect(cage,plan,transfer,locked){
  const cut=await finish(cage,plan,wallRings(plan,transfer.wall));
  if(!cut.stock.every(Boolean)||cut.shell.shells!==1||cut.shell.boundaryEdges||cut.shell.nonManifoldVertices)
    throw Error("Stock or shell check failed.");
  const {protectedPoints}=inspectStock(cut,transfer.pins,locked);
  const summary={hash:await digest(cut.bytes),mass:cut.volume*.0027,shell:cut.shell,stock:cut.stock,
    bores:cut.checks,protected:protectedPoints.size};
  return {cut,summary,protectedPoints};
}

export async function fit(base,plan,transfer,source,hot,pattern){
  const field=correctionField(base,bearing(plan),hot,pattern,transfer.pins);
  const allowance=transfer.budget-source.summary.mass;
  if(allowance<.10)throw Error("No mass available for reinforcement.");
  let travel=2.35,best;
  for(let i=0;i<4;i++){
    const cage=displace(base,field,travel);
    const result=await inspect(cage,plan,transfer,source.protectedPoints);
    const extra=result.summary.mass-source.summary.mass;
    if(!(extra>0))throw Error("No new stock.");
    if(extra<=allowance){
      best={cage,...result};
      if(extra>=allowance*.94||travel>=3.3)break;
    }
    travel=Math.min(3.3,travel*(allowance-.045)/extra);
  }
  if(!best)throw Error("Mass cap exceeded.");
  const shift=displacements(base,best.cage);
  Object.assign(best.summary,{moved:shift.filter(v=>v>0).length,travel:Math.max(...shift)});
  return best;
}
