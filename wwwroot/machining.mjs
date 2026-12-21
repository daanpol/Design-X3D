import {inspectBore} from "./fairness.mjs";

export const types={plain:"Through",counterbore:"Counterbore",countersink:"Countersink",seat:"Bearing seat",spotface:"Spotface",thread:"Internal thread"};

export function defaults(b,kind="plain"){
  const r=b.radius,h=b.high-b.low;
  return {kind,side:"low",diameter:+(2*r*(kind==="thread"?1.12:1.55)).toFixed(3),
    depth:+(h*(kind==="spotface"||kind==="countersink" ? .08 : .18)).toFixed(3),angle:90,pitch:+(r*.3).toFixed(3)};
}
export function example(kind){
  return kind==="thread"?[
    {kind:"spotface",side:"low",diameter:19,depth:2.5},
    {kind:"thread",diameter:12.4,pitch:1.5},
    {kind:"seat",side:"low",diameter:24,depth:7}
  ]:[
    {kind:"counterbore",side:"low",diameter:18,depth:5},
    {kind:"countersink",side:"low",diameter:18,depth:1.8,angle:90},
    {kind:"seat",side:"low",diameter:24,depth:7}
  ];
}

// The original bore and axis are immutable. Coordinates below are in an
// axial section of the cutter, relative to the midpoint of the through-bore.
export function machine(b,edit){
  if(!edit||edit.kind==="plain")return b;
  const {kind,side,diameter,depth,angle,pitch}=edit;
  const R=diameter/2,r=b.radius,H=b.high-b.low,end=H/2+b.extra;
  if(!Object.hasOwn(types,kind)||!Number.isFinite(diameter)||R<=r+.01||R>r*10)
    throw Error("Choose a larger diameter than the through-bore, up to 10× its diameter.");
  if(kind==="thread"){
    // Single-start 60° V groove with flat crest and root.
    if(!Number.isFinite(pitch)||pitch<=0||pitch>H/2||2*end/pitch>96)
      throw Error("Choose a pitch giving 2 to 96 turns within the cutter.");
    const flank=(R-r)/Math.sqrt(3)/pitch;
    if(flank>.4)throw Error("The groove is too deep for this pitch. Increase pitch or reduce the major diameter.");
    return {...b,feature:{kind,diameter,pitch,flank}};
  }
  if(!["low","high"].includes(side)||!Number.isFinite(depth)||depth<=0)
    throw Error("Set a positive depth measured from an end plane.");
  const feature={kind,side,diameter,depth};
  if(kind==="countersink"){
    if(!Number.isFinite(angle)||angle<30||angle>150)throw Error("Set the included angle between 30° and 150°.");
    feature.angle=angle;
  }
  const floor=depth+(kind==="countersink"?(R-r)/Math.tan(angle*Math.PI/360):0);
  if(floor>H*.9)throw Error("Recess is too deep. Leave at least 10% of the bore length as a pilot.");
  const rings=[[-end,R],[depth-H/2,R],[floor-H/2,r],[end,r]];
  if(side==="high"){
    rings.reverse();
    for(const ring of rings)ring[0]*=-1;
  }
  return {...b,feature:{...feature,floor,rings}};
}

export function threadRadius(b,z,turn){
  const {pitch,flank,diameter}=b.feature;
  const phase=(z-b.low)/pitch-turn;
  const d=Math.abs(phase-Math.floor(phase)-.5);
  return b.radius+(diameter/2-b.radius)*Math.min(1,Math.max(0,(.0625+flank-d)/flank));
}

function meridian(b,turn){
  const {feature:f,radius:r,extra}=b,H=b.high-b.low;
  if(f.kind!=="thread")return f.rings;
  const {pitch,flank,diameter}=f,R=diameter/2;
  const end=H/2+extra,points=[[-end,r]];
  for(let k=Math.floor(-extra/pitch)-1;k<=Math.ceil((H+extra)/pitch);k++){
    for(const [phase,radius] of [[.4375-flank,r],[.4375,R],[.5625,R],[.5625+flank,r]]){
      const z=(k+turn+phase)*pitch-H/2;
      if(Math.abs(z)<end-.0001*pitch)points.push([z,radius]);
    }
  }
  points.push([end,r]);
  return points;
}

// Join adjacent angular samples. A helical column may have one extra knot
// where a turn wraps across the seam. Walk up both columns in height order.
export function cutterMesh(b){
  const n=b.segments,vertices=[],faces=[],cols=[];
  for(let i=0;i<n;i++){
    const a=2*Math.PI*i/n;
    cols.push(meridian(b,i/n).map(([z,r])=>{
      const id=vertices.length/3;
      vertices.push(r*Math.cos(a),r*Math.sin(a),z);
      return id;
    }));
  }
  for(const [i,left] of cols.entries()){
    const right=cols[(i+1)%n];
    if(b.feature.kind!=="thread"){
      for(let j=1;j<left.length;j++)faces.push(left[j-1],right[j-1],right[j],left[j-1],right[j],left[j]);
    }else{
      let j=0,k=0;
      while(j+1<left.length||k+1<right.length){
        const up=k+1===right.length||j+1<left.length&&vertices[3*left[j+1]+2]<vertices[3*right[k+1]+2];
        faces.push(left[j],right[k],up?left[++j]:right[++k]);
      }
    }
    if(i>0&&i<n-1)faces.push(cols[0][0],right[0],left[0],cols[0].at(-1),left.at(-1),right.at(-1));
  }
  return {numProp:3,vertProperties:new Float32Array(vertices),triVerts:new Uint32Array(faces)};
}

export function inspectProfile(mesh,b){
  const f=b.feature;
  if(!f)return {...inspectBore(mesh,b),samples:240};
  if(f.kind==="thread"){
    const H=b.high-b.low;
    const depths=Array.from({length:13},(_,i)=>b.low+H*(.1+.8*i/12));
    return {...inspectBore(mesh,b,depths,(z,t)=>threadRadius(b,z,t)),samples:depths.length*48};
  }
  const {floor,depth,diameter,side}=f,H=b.high-b.low;
  const from=d=>side==="low"?b.low+d:b.high-d;
  const depths=[.10,.28,.5,.72,.90].map(t=>from(floor+t*(H-floor)));
  if(f.kind==="countersink")for(const t of [.05,.25,.5,.75,.95])depths.push(from(depth+t*(floor-depth)));
  else for(const t of [.7,.85,.98])depths.push(from(depth*t));
  const target=z=>{
    const d=side==="low"?z-b.low:b.high-z;
    if(d>=floor)return b.radius;
    return f.kind==="countersink"?diameter/2-(d-depth)*Math.tan(f.angle*Math.PI/360):diameter/2;
  };
  return {...inspectBore(mesh,b,depths,target),samples:depths.length*48};
}
