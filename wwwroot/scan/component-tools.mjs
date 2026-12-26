import * as T from '../vendor/three/three.module.min.js';

const $ = id=>document.getElementById(id);
const vector = values=>new T.Vector3(...values);
const axisAt = i=>new T.Vector3().setComponent(i,1);
const fixed = x=>Number(x.toFixed(3));
const primary='#36c8b3', secondary='#ff9550';

export function operationHistory(history) {
  const ops=history.operations||[], last=ops.at(-1);
  $('changeSummary').hidden=!last;
  $('assemblyParent').hidden=!history.parent;
  $('assemblyParent').textContent=last?'← Parent revision':'← Edit fits';
  $('assemblyParent').href='?case='+history.parent+(last?(last.command.kind==='start'?'':'&view=parts'):'&view=features');
  $('assemblyNote').textContent=history.baseKind && history.baseKind!=='valve'
    ? 'Manual reconstruction. Check inferred faces against the scan before using the result.'
    : 'Exterior reconstruction. Hidden joints are estimates. Check passages in Section.';
  if (history.baseKind==='shells')
    $('assemblyNote').textContent='Closed scan shells fitted independently. Coaxial matches suggest possible mates. Verify contact and clearance.';
  if (!last) return;
  $('editHistory').open=false;
  const list=$('revisionList');
  list.replaceChildren();
  const vectorText=p=>'('+p.map(fixed).join(', ')+')';
  for (let i=ops.length-1;i>=0;i--) {
    const op=ops[i], cmd=op.command, next=ops[i+1];
    const row=document.createElement(next?'a':'strong');
    if (next) row.href='?case='+encodeURIComponent(next.parent)+'&view=parts';
    row.textContent=(i+1)+' · '+op.title;
    const desc=document.createElement('small');
    if (cmd.kind==='split') desc.textContent='Normal '+vectorText(cmd.normal)+' · Offset '+fixed(cmd.offset)+' mm';
    if (cmd.kind==='bore') desc.textContent='Ø'+fixed(cmd.diameter)+' mm · '+vectorText(cmd.through[0])+' → '+vectorText(cmd.through[1])+' mm';
    if (cmd.kind==='merge') desc.textContent='Parts '+cmd.part+' + '+cmd.other+' · Gap '+fixed(op.gap)+' mm';
    if (cmd.kind==='start') desc.textContent='STEP base from original revision';
    row.append(desc);
    list.append(row);
  }
  const original=document.createElement('a');
  original.href='?case='+encodeURIComponent(ops[0].parent)+(ops[0].command.kind==='start'?'':'&view=parts');
  original.textContent='Open original revision';
  list.append(original);
  $('opIndex').textContent='Edit '+ops.length;
  $('lastOperation').textContent=last.title;
  const change=(last.deltaVolume>0?'+':'')+(last.deltaVolume/1000).toFixed(3)+' cm³';
  $('opDelta').textContent=({
    bore:'Ø'+fixed(last.diameter||0)+' mm · Through cut · '+change,
    split:'Gap '+fixed(last.gap||0)+' mm · '+change,
    merge:'Joined '+fixed(last.faceArea||0)+' mm² · '+change,
    start:'The original feature tree is in the parent revision.',
  })[last.command.kind];
}

// The coloured preview is evaluated per fragment so that a split through a
// large planar triangle lands in exactly the same place as on a dense mesh.
function shade(material,uniforms) {
  if (material.userData.guide) return;
  material.userData.guide=true;
  material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,uniforms);
    shader.vertexShader='varying vec3 scanLocal;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nscanLocal=position;');
    shader.fragmentShader='varying vec3 scanLocal; uniform vec3 axisN, axisP, orange; uniform float toolR, band;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec3 rel = scanLocal-axisP;
        float signedGap = dot(axisN,rel);
        float radiusGap = toolR-length(rel-axisN*signedGap);
        float edge = toolR>0.0 ? radiusGap : signedGap;
        if(dot(axisN,axisN)>0.5) {
          if(edge>0.0) diffuseColor.rgb=orange;
          if(abs(edge)<band) diffuseColor.rgb=vec3(1.,.90,.57);
        }`);
  };
  material.customProgramCacheKey=()=> 'component-preview';
  material.needsUpdate=true;
}

export function createWorkshop(model,viewer,scene,enter,exit,build) {
  const parts=model.meta.audit.parts;
  const operations=[...document.querySelectorAll('[data-operation]')];
  const directions=[...document.querySelectorAll('[data-cut-axis]')];
  let active=false, kind, axis, index, picks=[], normal, lo, hi, command=null;
  let extras=[], centre, size, span;
  const uniforms={
    axisN:{value:new T.Vector3()},axisP:{value:new T.Vector3()},
    toolR:{value:0},orange:{value:new T.Color(secondary)},band:{value:0},
  };
  const button=$('applyEdit'), source=$('editSource'), mate=$('mate');
  source.replaceChildren(...parts.map((p,i)=>new Option(p.name,i+1)));
  function discard() {
    for (const o of extras) if (o.parent) {
      o.removeFromParent();
      o.geometry.dispose();
      o.material.dispose();
    }
    extras=[];
  }
  function guide(geometry,pos,dir,color,alpha,lines=false) {
    const settings={color,transparent:true,opacity:alpha,depthWrite:false,depthTest:false};
    const obj=lines ? new T.LineSegments(geometry,new T.LineBasicMaterial(settings))
      : new T.Mesh(geometry,new T.MeshBasicMaterial({...settings,side:T.DoubleSide}));
    obj.position.copy(pos);
    if (dir) obj.quaternion.setFromUnitVectors(axisAt(2),dir);
    obj.renderOrder=lines?5:3;
    scene().parent.add(obj);
    extras.push(obj);
  }
  function product() {
    return scene().items.find(item=>item.userData.face===index);
  }
  function options() {
    const merge=kind==='merge';
    $('editPair').hidden=!merge;
    $('editPlane').hidden=merge;
    $('boreSettings').hidden=kind!=='bore';
    $('splitSettings').hidden=kind!=='split' || !normal;
    $('pickRow').hidden=axis!==3;
    $('offsets').hidden=axis===3;
    $('pickState').textContent=picks.length+' / 2 points';
    for (const el of operations) {
      el.setAttribute('aria-pressed',el.dataset.operation===kind);
      el.disabled=el.dataset.operation==='merge' && parts.length<2;
    }
    directions.forEach((el,i)=>el.setAttribute('aria-pressed',axis===i));
    const legend=kind==='split'?['Part A','Part B']:kind==='merge'?['First solid','Second solid']:['Retained solid','Proposed cut'];
    $('editLegend').innerHTML=legend.map((name,i)=>'<span><i style="background:'+
      (i?secondary:primary)+'"></i>'+name+'</span>').join('');
    $('editHint').textContent=axis===3 ? (kind==='split'
      ? 'Pick two points across the part from one view. The cut passes through that line in the viewing direction.'
      : 'Pick the entry and exit on opposite sides. Orbit between picks. The bore extends through the entire component.')
      : kind==='split' ? 'Drag the slider or enter a position in the fitted scan frame. The bright line marks the cut.'
        : 'Choose the axis, centre coordinates and diameter. The bore is a manual design feature.';
  }
  function preview() {
    if (!active) return;
    discard();
    command=null;
    const merge=kind==='merge', split=kind==='split';
    options();
    const {parent,items}=scene();
    for (const obj of items) {
      const id=obj.userData.face;
      obj.visible=merge || id===index;
      obj.position.set(0,0,0);
      obj.material.color.set(id===index?primary:merge && id===+mate.value?secondary:'#354a5b');
      if (id===index) shade(obj.material,uniforms);
    }
    uniforms.axisN.value.set(0,0,0);
    uniforms.band.value=span*.0028;
    uniforms.toolR.value=0;
    for (const p of picks) guide(new T.SphereGeometry(span*.017,18,12),p,null,'#fff0ae',.95);
    let status='Pick two points on the selected solid.';
    if (merge) {
      if (+mate.value && +mate.value!==index) {
        command={kind,part:index,other:+mate.value};
        status=parts.length+' → '+(parts.length-1)+' solids · Check shared face';
      } else status='Choose the second component.';
    } else if (normal) {
      const offset=$('offset').valueAsNumber;
      const r=$('diameter').valueAsNumber/2;
      if (split && Number.isFinite(offset) && offset>lo && offset<hi) {
        const c=centre.clone().addScaledVector(normal,offset-centre.dot(normal));
        const plane=new T.PlaneGeometry(span*1.12,span*1.12);
        guide(plane,c,normal,'#ffd092',.12);
        guide(new T.EdgesGeometry(plane),c,normal,'#ffd294',.9,true);
        uniforms.axisN.value.copy(normal);
        uniforms.axisP.value.copy(c);
        command={kind,part:index,normal:normal.toArray(),offset};
        status=parts.length+' → '+(parts.length+1)+' solids · '+fixed(offset)+' mm';
      } else if (split) status='Position the cut inside the part.';
      else if (r>=.05 && r<span*.45 && (axis===3 || [$('boreU'),$('boreV')].every(x=>Number.isFinite(x.valueAsNumber)))) {
        const c=centre.clone();
        let through;
        if (axis===3) {
          through=picks.map(p=>p.toArray());
          c.lerpVectors(...picks,.5);
        } else {
          c.setComponent((axis+1)%3,$('boreU').valueAsNumber);
          c.setComponent((axis+2)%3,$('boreV').valueAsNumber);
          through=[lo,hi].map(x=>c.clone().setComponent(axis,x).toArray());
        }
        const length=axis===3?picks[0].distanceTo(picks[1]):hi-lo;
        const cylinder=new T.CylinderGeometry(r,r,length+span*.2,64).rotateX(Math.PI/2);
        guide(cylinder,c,normal,secondary,.23);
        guide(new T.EdgesGeometry(cylinder,20),c,normal,'#ffb877',1,true);
        uniforms.axisN.value.copy(normal);
        uniforms.axisP.value.copy(c);
        uniforms.toolR.value=r;
        command={kind,part:index,through,diameter:r*2};
        status='Ø'+fixed(r*2)+' mm · Straight through bore';
      } else status='Check the diameter and centre coordinates.';
    }
    $('editMetrics').textContent=status;
    button.disabled=!command;
    $('editWarning').textContent=(split?'A small clearance separates the two halves. ':merge?'Only the gap at the shared flat faces will be filled. ':'The cut affects this component only. ')+
      'Build to save a new revision with checked STEP and STL files.';
    parent.updateMatrixWorld(true);
    viewer.invalidate();
  }
  function bounds(projection,value) {
    const pos=product().geometry.attributes.position;
    lo=Infinity;
    hi=-Infinity;
    const p=new T.Vector3();
    for (let i=0;i<pos.count;i++) {
      const t=p.fromBufferAttribute(pos,i).dot(projection);
      lo=Math.min(lo,t);
      hi=Math.max(hi,t);
    }
    const offset=$('offset');
    offset.min=lo;
    offset.max=hi;
    offset.value=fixed(value??(lo<0 && hi>0 && Math.min(-lo,hi)>.18*(hi-lo) ? 0 : (hi+lo)/2));
    $('planeSlider').value=1000*(offset.valueAsNumber-lo)/(hi-lo);
  }
  function orient(next) {
    axis=next;
    picks=[];
    normal=axis<3?axisAt(axis):null;
    if (normal) {
      bounds(normal);
      for (const [k,d] of [['u',1],['v',2]]) {
        const j=(axis+d)%3;
        $(k+'Label').textContent='XYZ'[j]+' centre · mm';
        const v=centre.getComponent(j);
        $('bore'+k.toUpperCase()).value=fixed(Math.abs(v)<size.getComponent(j)*.25?0:v);
      }
    }
    preview();
  }
  function focus() {
    if (kind==='merge') viewer.fit();
    else viewer.focusBoundary({center:centre.toArray(),span:span*.85,keepDirection:true});
  }
  function choose(id) {
    index=id;
    source.value=index;
    mate.replaceChildren(new Option('Choose a component…',''),
      ...parts.flatMap((p,i)=>i+1!==index?[new Option(p.name,i+1)]:[]));
    const geometry=product().geometry;
    geometry.computeBoundingBox();
    centre=geometry.boundingBox.getCenter(new T.Vector3());
    size=geometry.boundingBox.getSize(new T.Vector3());
    span=Math.max(...size.toArray());
    const minSide=Math.min(...size.toArray());
    $('diameter').value=Math.max(.1,fixed(minSide*.32));
    // The fitted housing's X axis is the barrel centreline.
    const barrel=parts[id-1].name==='Valve housing';
    orient(barrel?0:size.toArray().indexOf(kind==='bore'?minSide:span));
    focus();
  }
  function hit(surface,viewDirection) {
    if (!active || !surface) return;
    const id=surface.object.userData.face;
    if (kind==='merge') {
      if (id!==index) mate.value=id;
    } else if (axis===3) {
      if (picks.length===2) picks=[];
      const p=surface.object.worldToLocal(surface.point.clone());
      picks.push(p);
      normal=null;
      if (picks.length===2) {
        const n=picks[1].clone().sub(picks[0]);
        if (kind==='split') n.cross(viewDirection);
        if (n.length()<.01) picks.pop();
        else {
          normal=n.normalize();
          if (kind==='split') bounds(normal,normal.dot(picks[0]));
        }
      }
    }
    preview();
  }
  function open(id,op='split') {
    active=true;
    kind=op==='merge' && parts.length<2?'split':op;
    document.body.classList.add('editingMode');
    $('assemblyPanel').classList.add('editing');
    $('workshop').hidden=$('editLegend').hidden=false;
    $('result').scrollTop=0;
    enter();
    choose(id||1);
  }
  function close(restore=true) {
    active=false;
    discard();
    document.body.classList.remove('editingMode');
    $('assemblyPanel').classList.remove('editing');
    $('workshop').hidden=$('editLegend').hidden=true;
    if (restore) exit();
  }
  source.onchange=()=>choose(+source.value);
  mate.onchange=preview;
  operations.forEach(el=>el.onclick=()=>{
    if (el.dataset.operation===kind) return;
    kind=el.dataset.operation;
    choose(index);
  });
  directions.forEach((el,i)=>el.onclick=()=>orient(i));
  $('clearPicks').onclick=()=>orient(3);
  $('offset').oninput=()=>{
    $('planeSlider').value=1000*($('offset').valueAsNumber-lo)/(hi-lo);
    preview();
  };
  $('planeSlider').oninput=()=>{
    $('offset').value=fixed(lo+(hi-lo)*$('planeSlider').valueAsNumber/1000);
    preview();
  };
  for (const name of ['diameter','boreU','boreV']) $(name).oninput=preview;
  $('exitEdit').onclick=()=>close();
  button.onclick=()=>{if (command) build(command);};
  return {open,close,hit,preview,focus,active:()=>active};
}
