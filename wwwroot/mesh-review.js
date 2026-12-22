import {structureView} from "./structure-view.js";
import {convergenceIssues,interpretation} from "./convergence.mjs";

const fmt=(x,n=2)=>x.toFixed(n);
const pct=x=>fmt(100*x)+"%";
const delta=(x,y)=>(x>y?"+":"")+pct(x/y-1);
const count=x=>x.toLocaleString("en-US");
const loadName=(c,i)=>"LC"+(i+1)+" · "+c.force+" N "+["−X","+X","−Y","+Y","−Z","+Z"][c.direction];

export async function unpack(source,n){
  const bytes=typeof source==="string"?Uint8Array.from(atob(source),c=>c.charCodeAt(0)):source;
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buffer=await new Response(stream).arrayBuffer();
  const [version,nv,nf,nc]=new Uint32Array(buffer,0,4);
  if(version!==1||nc!==n||nv<4||nf<4||nf>1040000||buffer.byteLength!==4*(4+nv*3+nf*(3+nc)))
    throw Error("Incomplete mesh layer.");
  const coords=new Float32Array(buffer,16,nv*3),ids=new Uint32Array(buffer,16+nv*12,nf*3);
  const fields=new Float32Array(buffer,16+(nv+nf)*12);
  if(ids.some(i=>i>=nv)||coords.some(v=>!Number.isFinite(v))||fields.some(v=>!Number.isFinite(v)||v<0))
    throw Error("Invalid mesh layer.");
  return {coords,ids,fields,nf};
}

// Separate face vertices keep the discontinuous cell-centre samples intact.
export function triangles({coords,ids,fields,nf},lc,lines){
  const n=ids.length,positions=new Float32Array(n*3),normals=new Float32Array(n*3);
  const field=new Float32Array(n),indices=new Uint32Array(n),wire=lines?[]:null;
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
  for(let i=0;i<n;i++){
    const a=ids[i]*3;
    if(a+2>=coords.length)throw Error("Invalid face index.");
    indices[i]=i;
    for(let k=0;k<3;k++){
      const v=coords[a+k];positions[3*i+k]=v;
      lo[k]=Math.min(lo[k],v);hi[k]=Math.max(hi[k],v);
    }
    field[i]=fields[lc*nf+Math.floor(i/3)];
  }
  const p=positions;
  for(let v=0;v<n;v+=3){
    const i=3*v;
    const a=p[i+3]-p[i],b=p[i+4]-p[i+1],c=p[i+5]-p[i+2];
    const x=p[i+6]-p[i],y=p[i+7]-p[i+1],z=p[i+8]-p[i+2];
    for(let j=i;j<i+9;j+=3){
      normals[j]=b*z-c*y;normals[j+1]=c*x-a*z;normals[j+2]=a*y-b*x;
    }
    if(lines)wire.push([v,v+1,v+2]);
  }
  return {mesh:{positions,normals,indices},field,wire,box:{origin:lo,dims:hi.map((x,k)=>x-lo[k]),h:1}};
}

// Aim through a visible surface triangle close to the element centre.
// The maximum itself can be inside the solid, so its ring is a projection.
export function sightline({positions:p,normals:n},point){
  let d=Infinity,face=0,center;
  for(let i=0;i<p.length;i+=9){
    const x=(p[i]+p[i+3]+p[i+6])/3,y=(p[i+1]+p[i+4]+p[i+7])/3,z=(p[i+2]+p[i+5]+p[i+8])/3;
    const r=(x-point[0])**2+(y-point[1])**2+(z-point[2])**2;
    if(r<d){face=i;center=[x,y,z];d=r;}
  }
  const normal=[n[face],n[face+1],n[face+2]],length=Math.hypot(...normal)||1;
  const candidates=[normal.map(x=>x/length)];
  for(let i=0;i<120;i++){
    const z=(i+.5)/60-1,r=Math.sqrt(1-z*z),a=i*2.39996323;
    candidates.push([r*Math.cos(a),r*Math.sin(a),z]);
  }
  const score=v=>v.reduce((sum,x,k)=>sum+x*normal[k]/length,0);
  function clear([dx,dy,dz]){
    if(Math.abs(dz)>.985||score([dx,dy,dz])<.08)return false;
    for(let i=0;i<p.length;i+=9){
      if(i===face)continue;
      // Ray against the plane, followed by barycentric edge tests.
      const den=dx*n[i]+dy*n[i+1]+dz*n[i+2];
      if(den<=0)continue;
      const x=center[0]-p[i],y=center[1]-p[i+1],z=center[2]-p[i+2];
      const t=-(x*n[i]+y*n[i+1]+z*n[i+2])/den;
      if(t<=0)continue;
      const u=x+t*dx,v=y+t*dy,w=z+t*dz;
      const a=p[i+3]-p[i],b=p[i+4]-p[i+1],c=p[i+5]-p[i+2];
      const l=p[i+6]-p[i],m=p[i+7]-p[i+1],o=p[i+8]-p[i+2];
      const s=(v*o-w*m)*n[i]+(w*l-u*o)*n[i+1]+(u*m-v*l)*n[i+2];
      if(s<0)continue;
      const h=(b*w-c*v)*n[i]+(c*u-a*w)*n[i+1]+(a*v-b*u)*n[i+2];
      if(h>=0&&s+h<=n[i]**2+n[i+1]**2+n[i+2]**2)return false;
    }
    return true;
  }
  candidates.sort((a,b)=>score(b)-score(a));
  return (candidates.find(clear)||candidates[0]).map(x=>-x);
}

export function meshReview(box){
  box.classList.add("mesh-review");
  box.innerHTML='<div class="mr-row"><h2>Mesh convergence</h2><span class="mr-status"></span>'+
    '<select aria-label="Refinement load case"></select></div>'+
    '<div class="mr-layout"><div class="mr-view"><canvas aria-label="Rotate the P2 surface and inspect the peak"></canvas>'+
    '<div class="mr-marker"></div><div class="mr-scale"></div><div class="mr-buttons">'+
    '<button data-wire aria-pressed="false">Mesh lines</button><button data-focus aria-pressed="false">Zoom to peak</button></div></div>'+
    '<div class="mr-info"><small></small><div class="mr-values"></div><svg viewBox="0 0 250 104" role="img" aria-label="Peak stress by mesh level in MPa"></svg>'+
    '<div class="mr-desc"></div></div></div>'+
    '<div class="overflow"><table><thead><tr><th>Mesh</th><th>Tets</th><th>Peak MPa</th><th>Δ peak</th><th>P95 MPa</th><th>Motion mm</th><th>Δ motion</th><th>Shift mm</th></tr></thead><tbody></tbody></table></div>'+
    '<p class="mr-diagnosis"></p><p class="mr-explain"></p><details><summary>Refinement and checks</summary><p class="mr-method"></p><p class="mr-source"></p></details>';
  const find=s=>box.querySelector(s),select=find("select"),marker=find(".mr-marker");
  const wire=find("[data-wire]"),focus=find("[data-focus]");
  let key,view,series,item,sources,lc=0,index=0,token=0;
  let points,lines=false,zoom=false;
  const plot=(levels,high)=>{
    const svg=find("svg");svg.replaceChildren();
    function shape(tag,attrs,label){
      const el=document.createElementNS("http://www.w3.org/2000/svg",tag);
      for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
      if(label!=null)el.textContent=label;
      svg.append(el);return el;
    }
    const x=j=>17+j*214/Math.max(1,levels.length-1),y=v=>78-55*v/high;
    const values=levels.map(l=>l.checks[lc].peak);
    const ref=item.checks[lc].peak;
    shape("path",{d:"M15 78H234 M15 "+y(ref)+"H234",stroke:"#b3c5ca","stroke-dasharray":"3 3"});
    shape("path",{d:values.map((v,j)=>(j?"L":"M")+x(j)+" "+y(v)).join(" "),fill:"none",stroke:"#007569","stroke-width":2.5});
    values.forEach((v,j)=>{
      shape("text",{x:x(j),y:y(v)-11},fmt(v,1));
      shape("text",{x:x(j),y:96},j?"R"+j:"P2");
      shape("circle",{cx:x(j),cy:y(v),r:5,fill:j===index?"#ea6029":"#007569",stroke:"white"});
      shape("rect",{x:x(j)-19,y:0,width:38,height:104,fill:"transparent",cursor:"pointer"}).onclick=()=>show(j,zoom);
    });
  };
  function render(layer,high,orient){
    const {mesh,field,wire:edges,box:g}=triangles(layer,lc,lines);
    const c=series.levels[index].checks[lc];
    points=c.peakAt;
    if(!view)view=structureView(find("canvas"),null,project=>{
      const [x,y]=project(points);
      marker.style.left=x+"px";marker.style.top=y+"px";
    });
    let frame=g;
    if(zoom){
      const width=Math.min(Math.max(...g.dims),6*series.limits.shift);
      frame={dims:[width,width,width],h:1,origin:points.map(x=>x-width/2)};
      if(orient)view.along(sightline(mesh,points),1.2);
    }else if(orient)view.along([-.29,1,-.28],1.06);
    view.surface(frame,mesh,false,field,high,null,false,edges);
    find("canvas").style.visibility="visible";
    marker.hidden=false;
  }
  async function show(j,orient=false){
    index=j;
    const ticket=++token;
    const levels=series.levels,level=levels[j],c=level.checks[lc],ref=item.checks[lc];
    const high=Math.max(ref.peak,...levels.map(l=>l.checks[lc].peak));
    const label=j?"Refinement "+j:"First P2 mesh";
    find("small").textContent=label+" · "+count(level.cells)+" tets";
    find(".mr-scale").textContent=fmt(high,1)+" MPa";
    const metrics=find(".mr-values");metrics.replaceChildren();
    for(const [k,value] of [["Peak",fmt(c.peak)+" MPa"],["Motion",fmt(c.maxMove,6)+" mm"],["GPU peak",fmt(ref.peak)+" MPa"]]){
      const line=document.createElement("div"),v=document.createElement("b");
      line.className="mr-row";v.textContent=value;line.append(k,v);metrics.append(line);
    }
    plot(levels,high);
    const position=c.peakAt.map(x=>fmt(x)).join(", ");
    find(".mr-desc").textContent="Peak XYZ · "+position+" mm. "+(j?count(level.marked)+" elements marked before this pass.":"Initial tetrahedral solve.");
    const table=find("tbody");table.replaceChildren();
    function row(name,r,n,d,k){
      const tr=table.insertRow(),cell=tr.insertCell();
      if(k==null)cell.textContent=name;
      else{
        const b=document.createElement("button");cell.append(b);
        b.textContent=name;b.onclick=()=>show(k,zoom);b.setAttribute("aria-pressed",j===k);
        if(k===j)tr.className="mr-selected";
      }
      const values=[count(n),fmt(r.peak),d?pct(d.peak):"—",r.p95?fmt(r.p95):"—",fmt(r.maxMove,6),d?pct(d.maxMove):"—",d?fmt(d.shift):"—"];
      const warn=[false,false,d?.peak>series.limits.peak,d?.p95>series.limits.p95,false,d?.maxMove>series.limits.maxMove,d?.shift>series.limits.shift];
      values.forEach((text,i)=>{const td=tr.insertCell();td.textContent=text;if(warn[i])td.className="issue";});
    }
    levels.forEach((l,k)=>row(k?"R"+k:"P2",l.checks[lc],l.cells,l.changes[lc],k));
    const initial=levels[0].checks[lc],end=levels.at(-1).checks[lc];
    find(".mr-diagnosis").textContent=interpretation(series,lc);
    find(".mr-explain").textContent="First to last P2 mesh · peak "+delta(end.peak,initial.peak)+
      " · motion "+delta(end.maxMove,initial.maxMove)+" · volume-weighted P95 "+delta(end.p95,initial.p95)+
      ". The ring projects the peak element centre, even through the part. Surface colours use adjacent element values.";
    marker.hidden=true;
    find("canvas").style.visibility="hidden";
    try{
      const data=await sources;
      if(ticket!==token)return;
      const layer=await unpack(data[j],level.checks.length);
      if(ticket===token)render(layer,high,orient);
    }catch(e){
      if(ticket===token)find(".mr-desc").textContent="Mesh display unavailable · "+e.message;
    }
  }
  select.onchange=()=>{lc=+select.value;show(index,zoom);};
  wire.onclick=()=>{lines=!lines;wire.setAttribute("aria-pressed",lines);show(index);};
  focus.onclick=()=>{zoom=!zoom;focus.setAttribute("aria-pressed",zoom);focus.textContent=zoom?"Fit part":"Zoom to peak";show(index,true);};
  return (selected,read)=>{
    const report=selected?.independent;
    if(key===report?.meshKey&&key)return;
    ++token;
    key=report?.meshKey;box.hidden=!key;
    if(!key){sources=item=series=null;return;}
    item=selected;series=report.convergence;
    lc=Math.min(lc,item.checks.length-1);
    sources=read(key);
    select.replaceChildren(...item.checks.map((c,i)=>new Option(loadName(c,i),i)));select.value=lc;
    const warning=convergenceIssues(item).length;
    const status=find(".mr-status");
    status.className="mr-status "+(warning?"issue":"good");
    status.textContent=series.status!=="stable"?"Unresolved · "+series.status:warning?"P2 stable · solver disagreement":"Stable on this mesh sequence";
    find(".mr-method").textContent="The first mesh is refined around competing stress peaks. Two successive passes must agree in every case within 2% for peak and P95, 0.5% for movement and "+
      fmt(series.limits.shift)+" mm for peak location. Each previous peak cell must shrink. Changes in the table are absolute differences from the previous pass. Dashed line shows the H8 peak.";
    find(".mr-source").textContent=report.solver+" · "+series.streak+" consecutive stable passes · STL "+report.hash;
    show(series.levels.length-1,true);
  };
}
