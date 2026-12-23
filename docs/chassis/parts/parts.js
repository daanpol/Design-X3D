'use strict';
const $=id=>document.getElementById(id);
const {rows,cases}=window.Study;
const kinds={Body:'Solids',Member:'Members',Joint:'Joints',Gear:'Running gear',Fixture:'Fixtures'};
const nameOf=r=>r.type==='Fixture'?['1 g · X','1 g · Y','1 g · Z']:cases.slice(0,r.peaks.length);
const fmt=(n,d=2)=>n===0?'0':Math.abs(n)<Math.max(.001,0.5*10**(-d))?Number(n).toExponential(2):n.toLocaleString('en-US',{maximumFractionDigits:d});
const unit=r=>r.type==='Fixture'?'mm':'MPa';
const flags=r=>r.status.startsWith('Review')||r.status.startsWith('Over')||r.status.includes('range');
const shards=new Map();
window.Fields={};
let current,kind='Body',step=0,token=0,shape,clip=false;
function tab(type){
  kind=type;$('search').value='';$('sort').value=type==='Joint'?'review':'id';
  list();load(filtered()[0])
}
function filtered(){
  const q=$('search').value.toLowerCase().trim();
  let items=rows.filter(r=>r.type===kind&&[r.id,r.object,r.title,r.scene,r.body,r.group,r.status].join(' ').toLowerCase().includes(q));
  if($('sort').value==='hot')items.sort((a,b)=>b.peaks[b.govern]-a.peaks[a.govern]);
  if($('sort').value==='review')items.sort((a,b)=>Number(!!b.sensitive)-Number(!!a.sensitive)||Number(flags(b))-Number(flags(a))||b.peaks[b.govern]-a.peaks[a.govern]);
  return items
}
function list(){
  [...$('tabs').children].forEach(t=>t.classList.toggle('active',t.dataset.kind===kind));
  const rs=filtered();$('count').textContent=rs.length.toLocaleString()+' listed';
  const fragment=document.createDocumentFragment();
  for(const r of rs){
    const t=document.createElement('button');t.className='row';t.dataset.id=r.id;t.title=r.title;
    t.classList.toggle('active',r===current);
    t.innerHTML='<span>'+r.title+'</span><small>'+r.id+' &nbsp; '+fmt(r.peaks[r.govern],3)+' '+unit(r)+(flags(r)?' &nbsp;<em>Review</em>':'')+'</small>';
    t.onclick=()=>load(r);fragment.appendChild(t)
  }
  $('list').replaceChildren(fragment)
}
for(const [k,v] of Object.entries(kinds)){
 const t=document.createElement('button');t.dataset.kind=k;t.innerHTML=v+' <b>'+rows.filter(r=>r.type===k).length+'</b>';t.onclick=()=>tab(k);$('tabs').appendChild(t)
}
$('search').oninput=list;$('sort').onchange=list;
async function decode(data,T){
 const input=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
 const response=new Response(new Blob([input]).stream().pipeThrough(new DecompressionStream('deflate')));
 return new T(await response.arrayBuffer())
}
function getShard(n){
 if(!shards.has(n))shards.set(n,new Promise((yes,no)=>{
  const t=document.createElement('script');t.src='fields-'+n+'.js';t.onload=yes;t.onerror=()=>no(Error('Missing field archive '+n));document.body.appendChild(t)
 }));
 return shards.get(n)
}
async function load(r,fromHash=false){
 const key=++token;current=r;step=r.govern;shape=null;
 if(!fromHash)history.replaceState(null,'','#'+r.id);
 document.querySelectorAll('.row.active').forEach(t=>t.classList.remove('active'));
 const selected=document.querySelector('[data-id="'+r.id+'"]');if(selected)selected.classList.add('active');
 $('status').textContent=r.status;$('status').classList.toggle('warn',flags(r));
 $('title').textContent=r.title;$('code').textContent=r.id+'   /   '+r.method+'   /   '+r.type;
 $('loading').textContent='Loading field…';$('plot').style.visibility='hidden';
 reset();setCase(step);
 try{
  await getShard(r.shard);const d=window.Fields[r.id];
  const [v,s,f]=await Promise.all([decode(d.xyz,Int16Array),decode(d.val,Uint8Array),decode(d.faces,Uint16Array)]);
  if(key!==token)return;
  if(s.length!==r.peaks.length*d.n||v.length!==d.n*3)throw Error('Field length mismatch');
  shape={d,v,s,f};$('plot').style.visibility='visible';$('loading').textContent='';draw()
 }catch(err){if(key===token)$('loading').textContent=err.message}
}
function setCase(j){
 const r=current;step=j;
 const fix=r.type==='Fixture',labels=nameOf(r),max=r.peaks[r.govern],val=r.peaks[j];
 $('cases').innerHTML='';$('loadingTitle').textContent=fix?'Inertia tests':'Load cases';
 for(const [i,t] of labels.entries()){
  const b=document.createElement('button');b.className='case'+(j===i?' active':'');
  b.innerHTML='<em>'+t+'</em><div class="track"><i style="width:'+100*r.peaks[i]/(max||1)+'%"></i></div><b>'+fmt(r.peaks[i],3)+'</b>';
  b.onclick=()=>setCase(i);$('cases').appendChild(b)
 }
 const detail=[['Method',r.method],['Material',r.alloy],['Blender ID',r.object||(r.type==='Gear'?'Idealized model':'Combined model')],[fix?'Input faces':'Elements',r.cells.toLocaleString()]];
 let help='';
 if(fix){
  const high=max>.01*Math.max(...r.span);
  detail.push(['Blender object',r.scene],['Region',r.group],['Restrained edge',r.fixture],['Fixed vertices',r.fixed],['Modulus',fmt(r.E)+' MPa'],['Density',r.density+' g/cm³'],['Poisson ratio',r.nu]);
  if(r.thickness)detail.push(['Test skin',fmt(r.thickness,3)+' mm']);
  help='Standard 1 g self-load on an assumed end support. Shading shows displacement magnitude on the unscaled surface. Material and thickness are proxies. This does not predict in-service capacity.';
  if(high)help='Large motion relative to size. Linear response is unreliable. '+help
 }else{
  detail.push(['Coarse elements',r.coarseCells.toLocaleString()],['Coarse peak',fmt(r.coarse[j])+' MPa'],[r.limit?'Screen value':'Assessment',r.limit?r.limit+' MPa':'Proxy only'],['Strain energy',fmt(r.energy[j],3)+' N·mm']);
  if(r.type==='Body'||r.type==='Gear'){
   detail.push(['Pitch',r.pitch+' mm'],['99th percentile',fmt(r.p99[j])+' MPa']);
   if(r.previous)detail.push(['First grid',fmt(r.previous[j])+' MPa']);
   help='Whole solid with hollow branches and solid joint cores. Colours show surface voxel stress. The numeric peak includes interior cells. The cut hides the near half of the surface samples.'
  }
  if(r.type==='Gear'){
    help='Assumed section and supports. '+r.note;
    if(r.regions){
      const region=Object.keys(r.regions).sort((a,b)=>r.regions[b][j]-r.regions[a][j])[0];
      detail.push(['Peak region',region])
    }
  }
  if(r.type==='Member'){
   detail.push(['OD × wall',r.diameter+' × '+r.wall+' mm'],['Span',fmt(r.length)+' mm'],['Beam screen',fmt(r.beam[j])+' MPa'],['Middle 80%',fmt(r.inside[j])+' MPa']);
   help='Individual flared tube loaded with its chassis end forces and moments. Colours show through-wall maxima. End constraints can raise local peaks. The displacement is the loaded end motion relative to the fixed end.'
  }
  if(r.type==='Joint'){
   if(r.previous)detail.push(['First grid',fmt(r.previous[j])+' MPa']);
   detail.push(['Radius',fmt(r.radius)+' mm'],['Branches',r.branches]);
   help='Idealized solid spherical junction. Transferred forces and moments act over smooth surface patches. Dots show tetrahedron centroid stresses. No drilled holes, press fits or bearing contact.';
   if(r.sensitive)help='Bearing footprint changes the screening decision. Open the sensitivity table below. '+help
  }
  if(r.status==='Review mesh')help='Mesh-sensitive peak. '+help;
 }
 const metrics=fix?[['Displacement',fmt(val,5)+' mm'],['Fixture axis',r.fixture],['Free DOFs',r.dofs.toLocaleString()]]:[['Peak stress',fmt(val)+' MPa'],['Displacement',fmt(r.disp[j],4)+' mm'],['Mesh change',val?fmt(100*(val-r.coarse[j])/val,1)+'%':'—']];
 $('metrics').innerHTML=metrics.map(([k,t])=>'<div class="metric"><span>'+k+'</span><b>'+t+'</b></div>').join('');
 $('detail').innerHTML=detail.map(([k,t])=>'<div><span>'+k+'</span><b>'+t+'</b></div>').join('')+(r.sensitive?'<a href="wheel-sensitivity.csv">Compare contact widths ↗</a>':r.regions?'<a href="wheel-regions.csv">See all spoke loads ↗</a>':'');
 $('cap').textContent=labels[j]+'  /  '+(fix?'Motion':'von Mises');
 $('max').textContent=fmt(val,fix?5:2)+' '+unit(r);$('explain').textContent=help;
 $('render').textContent=fix?'Displacement · mm':'Stress · MPa';draw()
}
const canvas=$('plot');
let yaw,pitch,zoom,hold;
function reset(){
 yaw=current.type==='Member'?-.2:current.type==='Joint'?.63:current.type==='Gear'?-.42:.9;
 pitch=current.type==='Member'?.43:current.type==='Joint'?.4:current.type==='Gear'?.23:.76;zoom=1;clip=false;$('cut').setAttribute('aria-pressed','false');draw()
}
const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true});
let program,points,indices;
if(gl){
 program=gl.createProgram();
 function shader(k,s){const a=gl.createShader(k);gl.shaderSource(a,s);gl.compileShader(a);if(!gl.getShaderParameter(a,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(a));gl.attachShader(program,a)}
 shader(gl.VERTEX_SHADER,`#version 300 es
 layout(location=0) in vec3 p;
 layout(location=1) in float value;
 uniform mat3 basis;
 uniform vec2 scale;
 uniform float diameter;
 out vec3 pos;
 out float field;
 void main(){field=value;pos=basis*p;gl_Position=vec4(pos.xy*scale,-.45*pos.z,1.);gl_PointSize=diameter;}`);
 shader(gl.FRAGMENT_SHADER,`#version 300 es
 precision highp float; in vec3 pos; in float field;
 uniform bool cut, particle;
 out vec4 colour;
 void main(){
 if(cut && pos.z>0.)discard;
 vec3 palette[6]=vec3[6](vec3(.27,.40,.67),vec3(.02,.71,.9),vec3(.35,.88,.73),vec3(.96,.85,.39),vec3(1.,.49,.18),vec3(.97,.20,.31));
 float a=min(4.9999,field*5.);int k=int(a);
 vec3 c=mix(palette[k],palette[k+1],fract(a));
 float shade=1.;
 if(!particle){vec3 normal=normalize(cross(dFdx(pos),dFdy(pos)));shade=.78+.28*abs(dot(normal,normalize(vec3(-.25,.4,1.))));}
 else{vec2 off=gl_PointCoord*2.-1.;if(length(off)>1.)discard;shade=.88+.16*(1.-dot(off,off));}
 colour=vec4(c*shade,1.);}`);
 gl.linkProgram(program);gl.useProgram(program);gl.enable(gl.DEPTH_TEST);
 points=gl.createBuffer();indices=gl.createBuffer()
}
function draw(){
 if(!shape)return;
 const {d,v,s,f}=shape;
 const w=canvas.width=Math.max(2,Math.floor(canvas.clientWidth*Math.min(devicePixelRatio,2)));
 const h=canvas.height=Math.max(2,Math.floor(canvas.clientHeight*Math.min(devicePixelRatio,2)));
 const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),t=Math.sin(pitch);
 const ax=[a,b,0],up=[-b*t,a*t,c],front=[b*c,-a*c,t];
 const n=current.peaks.length;const scale=Math.min(w*.455,h*.39*(current.type==='Member'?1.68:1))*zoom;
 const buf=new Float32Array(d.n*4);
 for(let i=0;i<d.n;i++){for(let j=0;j<3;j++)buf[4*i+j]=v[3*i+j]/30000;buf[4*i+3]=s[n*i+step]/255}
 const dia=current.pitch?scale*current.pitch/d.size*1.95:scale*.155;
 if(!gl){
  const ctx=canvas.getContext('2d');const pts=[];
  function dot(i,v){return v[0]*buf[4*i]+v[1]*buf[4*i+1]+v[2]*buf[4*i+2]}
  for(let i=0;i<d.n;i++)pts.push([w/2+scale*dot(i,ax),h/2-scale*dot(i,up),dot(i,front),buf[4*i+3]]);
  const tri=f.length?Array.from({length:d.tri},(_,i)=>[pts[f[3*i]],pts[f[3*i+1]],pts[f[3*i+2]]]):pts.map(t=>[t]);
  for(const p of tri.sort((a,b)=>a[0][2]-b[0][2])){if(clip&&p[0][2]>0)continue;ctx.fillStyle='hsl('+(220-220*p[0][3])+',83%,57%)';ctx.beginPath();if(p.length===1)ctx.arc(p[0][0],p[0][1],dia/2,0,Math.PI*2);else for(const v of p)ctx.lineTo(v[0],v[1]);ctx.fill()}
  return
 }
 gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
 const u=k=>gl.getUniformLocation(program,k);
 gl.uniformMatrix3fv(u('basis'),false,[a,up[0],front[0],b,up[1],front[1],0,c,t]);gl.uniform2f(u('scale'),2*scale/w,2*scale/h);
 gl.uniform1i(u('cut'),clip?1:0);gl.uniform1i(u('particle'),d.tri===0?1:0);gl.uniform1f(u('diameter'),Math.max(1.8,dia));
 gl.bindBuffer(gl.ARRAY_BUFFER,points);gl.bufferData(gl.ARRAY_BUFFER,buf,gl.DYNAMIC_DRAW);
 for(let k=0;k<2;k++){gl.enableVertexAttribArray(k);gl.vertexAttribPointer(k,k?1:3,gl.FLOAT,false,16,k*12)}
 if(f.length){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indices);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,f,gl.STATIC_DRAW);gl.drawElements(gl.TRIANGLES,f.length,gl.UNSIGNED_SHORT,0)}
 else gl.drawArrays(gl.POINTS,0,d.n)
}
canvas.onpointerdown=e=>{hold=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(hold){yaw-=(e.clientX-hold[0])*.009;pitch+=(e.clientY-hold[1])*.009;hold=[e.clientX,e.clientY];draw()}};
canvas.onpointerup=canvas.onpointercancel=()=>hold=null;
canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.35,Math.min(4,zoom*Math.exp(-e.deltaY*.001)));draw()};
$('cut').onclick=()=>{clip=!clip;$('cut').setAttribute('aria-pressed',String(clip));draw()};
$('reset').onclick=reset;$('worst').onclick=()=>setCase(current.govern);
new ResizeObserver(draw).observe(canvas);
function openHash(){
 const r=rows.find(x=>x.id===location.hash.slice(1));if(!r&&current)return;
 const pick=r||rows.find(x=>x.id==='VFL-Upper');kind=pick.type;$('search').value='';$('sort').value='id';list();load(pick,true);
 const selected=document.querySelector('.row.active');if(selected&&innerWidth>760)$('list').scrollTop=Math.max(0,selected.offsetTop-$('list').offsetTop-75)
}
window.onhashchange=openHash;openHash();
