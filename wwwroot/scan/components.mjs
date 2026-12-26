import * as T from '../vendor/three/three.module.min.js';
import { createWorkshop, operationHistory } from './component-tools.mjs';
import { componentBytes } from './structural-source.mjs';
import { bounds } from '../surface/geometry.mjs';

const $ = id=>document.getElementById(id);
const colors = ['#39bdad','#f1b458','#62a8ed','#ab96ed','#e59c55','#5a9ee4','#bbc7dc','#fa8454','#d2a3ed','#ffcc62','#ff9550','#59d9dd','#e690b7','#b2d878'];
const nearColor = '#49cbb9', farColor = '#ff874b';
const decode = s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const steps = ['segments','parts','support'];
export const partView = mode=>steps.includes(mode);

// Average only the neighbouring triangle normals that share a smooth patch.
// Preserve the flats, cut ends and sharp bends of the STEP tessellation.
function faceted(mesh, indices, supported, offset) {
  const pos = new Float32Array(indices.length*3);
  const corners = new Map();
  indices.forEach((v,i)=>{
    pos.set(mesh.positions.subarray(v*3,v*3+3),i*3);
    if (!corners.has(v)) corners.set(v,[]);
    corners.get(v).push(i);
  });
  const geo = new T.BufferGeometry();
  geo.setAttribute('position',new T.BufferAttribute(pos,3));
  geo.computeVertexNormals();
  const normals = geo.attributes.normal, smooth = normals.clone();
  const n = new T.Vector3(), other = new T.Vector3(), sum = new T.Vector3();
  for (const list of corners.values()) for (const i of list) {
    n.fromBufferAttribute(normals,i);
    sum.set(0,0,0);
    for (const j of list) {
      other.fromBufferAttribute(normals,j);
      if (n.dot(other)>.75) sum.add(other);
    }
    sum.normalize();
    smooth.setXYZ(i,sum.x,sum.y,sum.z);
  }
  geo.setAttribute('normal',smooth);
  if (supported) {
    const palette = [new T.Color(farColor),new T.Color(nearColor)];
    const rgb = new Float32Array(pos.length);
    for (let i=0;i<indices.length;i++) palette[supported[offset+Math.floor(i/3)]].toArray(rgb,i*3);
    geo.setAttribute('color',new T.BufferAttribute(rgb,3));
  }
  return geo;
}

export function assemblyPanel(model,viewer,render,params,build) {
  const a=model.meta.audit, parts=a.parts;
  const assignment=decode(a.assignment), nearby=decode(a.nearby);
  if (assignment.length*3!==model.cleaned.indices.length || nearby.length*3!==model.cad.indices.length ||
      parts.reduce((n,p)=>n+p.count,0)!==nearby.length || assignment.some(k=>k>parts.length))
    throw Error('Component ranges disagree with the verified meshes.');
  let current='parts', selected=Number(params.get('part'))||0;
  if (!Number.isInteger(selected) || !parts[selected-1]) selected=0;
  let solo=!!selected && params.get('solo')==='1', animation=0, items=[], parent;
  const rows=[];
  const canvas=$('canvas');
  const span=model.mesh.box.span;
  // A cylindrical body in a bore should withdraw towards its shoulder.
  // Compute this visual offset separately from the original scanner mesh.
  const travel=parts.map(part=>{
    const shank=part.cylinders?.find(c=>c.mate && !c.cut);
    const shoulder=shank && part.cylinders.find(c=>!c.cut && c.radius>shank.radius);
    if(!shoulder) return part.direction;
    const axis=new T.Vector3(...shank.axis);
    const head=new T.Vector3(...shoulder.center).sub(new T.Vector3(...shank.center));
    const side=Math.sign(axis.dot(head));
    return side ? axis.multiplyScalar(side*Math.max(span*.38,2.1*shank.half)).toArray() : part.direction;
  });
  const threshold=+a.limit.toFixed(2);
  // Keep the colours of untouched parts stable as positional IDs shift.
  const ops=model.meta.history.operations||[];
  let next=parts.length+ops.reduce((n,{command:c})=>n+(c.kind==='merge'?1:c.kind==='split'?-1:0),0);
  const swatches=Array.from({length:next},(_,i)=>i);
  for (const {command:c} of ops) {
    if (c.kind==='split') swatches.splice(c.part,0,next++);
    if (c.kind==='merge') swatches.splice(c.other-1,1);
  }
  const palette=i=>i ? colors[swatches[i-1]%colors.length] : '#677484';
  const spread=$('spread');
  spread.value=parts.length===1 ? 0 : (params.get('spread')??65);
  const groups = Array.from({length:parts.length+1},()=>[]);
  for (let i=0;i<assignment.length;i++) {
    const j=i*3, t=model.cleaned.indices;
    groups[assignment[i]].push(t[j],t[j+1],t[j+2]);
  }
  $('edgeStatus').textContent=a.badEdges+' bad edges';
  $('collisionStatus').textContent=a.pairs+' pairs checked';
  operationHistory(model.meta.history);
  let snapshot, loading=false;
  const editor=createWorkshop(model,viewer,()=>({items,parent}),()=>{
    stop();
    snapshot={current,solo,spread:spread.value};
    loading=true;
    solo=false;
    spread.value=0;
    render('parts');
    loading=false;
  },()=>{
    solo=snapshot.solo;
    spread.value=snapshot.spread;
    render(snapshot.current);
    focus();
  },build);
  $('editBodies').onclick=()=>editor.open(selected||1);
  $('partList').replaceChildren();
  parts.forEach((part,i)=>{
    const row=document.createElement('button');
    row.dataset.component=i+1;
    row.title='Inspect '+part.name;
    row.setAttribute('aria-label',part.name);
    row.style.setProperty('--swatch',palette(i+1));
    const status=document.createElement('span');
    status.textContent='✓ Closed';
    row.append(document.createElement('i'),part.name,status);
    row.onclick=()=>select(i+1);
    $('partList').append(row);
    rows.push(row);
  });

  function remember() {
    if (!partView(current)) return;
    const url=new URLSearchParams({case:model.id,view:current,spread:spread.value});
    if (selected) url.set('part',selected);
    if (solo) url.set('solo',1);
    history.replaceState({},'','?'+url);
  }
  function stop() {
    cancelAnimationFrame(animation);
    animation=0;
    $('animateParts').textContent='Play steps';
  }
  function layout() {
    if (!parent || !partView(current)) return;
    const t=+spread.value/100;
    const box=model.mesh.box;
    const padding=!solo && canvas.clientWidth < 1.12*canvas.clientHeight ? 1.16 : 1;
    const scale=1/(span*(1+(solo?0:.45*t))*padding);
    parent.scale.setScalar(scale);
    parent.position.set(...box.center.map((v,i)=>-scale*(v+(i===2 && !solo ? span*.16*t : 0))));
    for (const mesh of items) {
      const id=mesh.userData.face;
      mesh.visible=solo ? id===selected : !!id || !t;
      if (id) mesh.position.set(...travel[id-1]).multiplyScalar(solo ? 0 : t);
    }
    parent.updateMatrixWorld(true);
    $('amount').textContent=solo ? 'Isolated' : spread.value+'%';
    $('together').setAttribute('aria-pressed',!t && !solo);
    $('apart').setAttribute('aria-pressed',t===1 && !solo);
    viewer.invalidate();
  }
  function refresh() {
    const split=partView(current);
    const part=parts[selected-1];
    $('bodyCount').textContent=parts.length+(current==='segments' ? ' scan region' : ' watertight solid')+(parts.length===1?'':'s');
    $('checks').hidden=current==='segments';
    $('partHeading').lastElementChild.textContent=current==='segments' ? 'Scan triangles' : 'STEP + STL';
    $('distanceKey').hidden=current!=='support';
    $('partInfo').hidden=!part;
    $('explorePart').hidden=!part?.stock;
    $('interpretation').textContent = ({
      segments:(a.coverage*100).toFixed(1)+'% of cleaned area assigned by nearest solid within '+threshold+' mm. Grey is unassigned and hides when separated.',
      parts:'Select a part to inspect it. Each closed mesh was checked against its reimported STEP solid.',
      support:'Distance from CAD to scan at triangle centres. Orange can indicate a closure, missing data or a poor fit.',
      section:'Cut through the assembled solids. Scan trace shows what was observed. Filled interiors are assumptions.',
      delta:'Original scan to fitted CAD. P95 '+a.forward.p95.toFixed(2)+' mm across the full model.',
    })[current] || 'Select a component to return to its closed geometry.';
    $('animateParts').disabled=$('apart').disabled=spread.disabled=parts.length===1;
    $('spreadControl').hidden=!split || parts.length===1;
    $('editBodies').hidden=!split;
    if (part) {
      $('partInfo').style.setProperty('--swatch',palette(selected));
      $('partTitle').textContent=part.name;
      const mates=(part.cylinders||[]).filter(f=>f.mate);
      $('partNote').textContent=mates.length ?
        mates.map(f=>'Ø'+(f.radius*2).toFixed(2)+' mm '+(f.cut?'bore':'shaft')+' ↔ '+parts[f.mate-1].name+
        ' · '+f.clearance.toFixed(3)+' mm radial gap').join(' / ') : part.note;
      $('partStats').textContent=part.count.toLocaleString('en-US')+' CAD triangles · '+part.badEdges+' bad edges\n'+
        part.samples.toLocaleString('en-US')+' scan matches · '+part.median.toFixed(2)+' mm median\n'+
        (part.near*100).toFixed(1)+'% of CAD area within '+threshold+' mm';
      $('isolatePart').textContent=solo?'Restore assembly':'Isolate';
    }
    rows.forEach((row,i)=>{
      row.setAttribute('aria-pressed',i+1===selected);
      row.lastElementChild.textContent=current==='segments' ? parts[i].samples.toLocaleString('en-US') : '✓ Closed';
    });
    if (part) {
      const row=rows[selected-1], list=$('partList'), offset=row.offsetTop-list.offsetTop;
      if (offset<list.scrollTop || offset+row.offsetHeight>list.scrollTop+list.clientHeight) list.scrollTop=offset;
    }
    for (const mesh of items) {
      const id=mesh.userData.face;
      const dim = !!selected && selected!==id;
      mesh.material.color.set(current==='support'?'#ffffff':palette(id));
      if (dim) mesh.material.color.lerp(new T.Color('#53667a'),.78).multiplyScalar(.62);
    }
    layout();
    remember();
    if (editor.active() && !loading) editor.preview();
  }
  function focus() {
    if (editor.active()) return editor.focus();
    layout();
    const mesh=items.find(m=>m.userData.face===selected);
    if (solo && mesh) {
      // Both the open scan patch and closed part use the same camera target.
      const part=parts[selected-1];
      if (!part.bounds) {
        const ids=model.cad.indices.subarray(part.start*3,(part.start+part.count)*3);
        const xyz=new Float32Array(ids.length*3);
        ids.forEach((id,i)=>xyz.set(model.cad.positions.subarray(id*3,id*3+3),i*3));
        part.bounds=bounds(xyz);
      }
      viewer.focusBoundary({center:part.bounds.center,span:part.bounds.span*.77,keepDirection:true});
    } else viewer.fit();
  }
  function select(id) {
    stop();
    const previous=solo;
    selected=id>0 && id!==selected ? id : 0;
    if (!selected) solo=false;
    if (!partView(current)) render('parts');
    else refresh();
    if (solo || previous) focus();
  }

  function draw(group,wire,mode) {
    parent=group;
    items=[];
    current=mode;
    const support=mode==='support';
    const segmented=mode==='segments';
    const scan=new T.BufferGeometry();
    if (segmented) {
      scan.setAttribute('position',new T.BufferAttribute(model.cleaned.positions,3));
      scan.setIndex(new T.BufferAttribute(model.cleaned.indices,1));
      scan.computeVertexNormals();
    }
    for (let id=segmented?0:1;id<=parts.length;id++) {
      let geo;
      if (segmented) {
        if (!groups[id].length) continue;
        geo=new T.BufferGeometry();
        geo.setAttribute('position',scan.attributes.position);
        geo.setAttribute('normal',scan.attributes.normal);
        geo.setIndex(groups[id]);
      } else {
        const {start,count}=parts[id-1];
        const indices=model.cad.indices.subarray(start*3,(start+count)*3);
        geo=faceted(model.cad,indices,support?nearby:null,start);
      }
      const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({
        side:T.DoubleSide,roughness:.43,metalness:.18,vertexColors:support,wireframe:wire,
      }));
      mesh.userData.face=id;
      items.push(mesh);
      group.add(mesh);
    }
    return {parts:items,paths:[],pick:select,editHit(hit,direction){
      if (!editor.active()) return false;
      editor.hit(hit,direction);
      return true;
    }};
  }
  function modeChanged(mode) {
    current=mode;
    stop();
    if (!partView(mode)) {
      parent=null;
      items=[];
      if (solo) viewer.fit();
      solo=false;
    }
    refresh();
  }
  function setSpread(value) {
    stop();
    const reset=solo;
    solo=false;
    spread.value=value;
    refresh();
    if (reset) focus();
  }
  spread.oninput=()=>setSpread(spread.value);
  $('together').onclick=()=>setSpread(0);
  $('apart').onclick=()=>setSpread(100);
  $('animateParts').onclick=()=>{
    if (animation) {
      stop();
      remember();
      return;
    }
    selected=0;
    setSpread(0);
    render('segments');
    $('animateParts').textContent='Stop';
    const start=performance.now();
    function tick(now) {
      const t=Math.max(0,Math.min(1,(now-start-1700)/2600));
      spread.value=Math.round(t*t*(3-2*t)*100);
      layout();
      if (now-start<6000) animation=requestAnimationFrame(tick);
      else render('parts');
    }
    animation=requestAnimationFrame(tick);
  };
  $('isolatePart').onclick=()=>{
    if (!selected) return;
    stop();
    solo=!solo;
    if (!partView(current)) render('parts');
    else refresh();
    focus();
  };
  $('allParts').onclick=()=>select(0);
  $('explorePart').onclick=()=>{
    if (parts[selected-1]?.stock) location.assign('../redesign/?scan='+model.id+'&part='+selected);
  };
  $('studyPart').onclick=()=>{
    if (parts[selected-1]) location.assign('../structure.html?scan='+model.id+'&part='+selected);
  };
  $('partDownload').onclick=()=>{
    const part=parts[selected-1];
    if (!part) return;
    // Keep the scanner frame. Scene transforms and exploded offsets are display-only.
    const bytes=componentBytes(model.cadBytes,part);
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([bytes],{type:'model/stl'}));
    link.download=part.file+'.stl';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };
  $('distanceKey').innerHTML='<span><i style="--swatch:'+nearColor+'"></i>Within '+threshold+' mm</span>'+
    '<span><i style="--swatch:'+farColor+'"></i>Farther from scan</span>';
  return {draw,modeChanged,focus,stop,editor,
    dispose(){ stop(); editor.close(false); },
    replay:()=>$('animateParts').click()};
}
