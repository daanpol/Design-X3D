// The CAD STL is in scanner coordinates. Never transfer Three.js display buffers.
import {hash, bounds, plus, dot, len, times, unit} from '../surface/geometry.mjs';
import {readStl} from '../mesh.js';

const guid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
function check(condition,reason) {
  if (!condition) throw Error(reason);
}

export function componentBytes(bytes,part) {
  const offset=84+part.start*50;
  check(Number.isSafeInteger(part.start) && part.start>=0 && Number.isSafeInteger(part.count) &&
    part.count>0 && offset+50*part.count<=bytes.byteLength,'Invalid component triangle range.');
  const copy=new ArrayBuffer(84+50*part.count);
  new DataView(copy).setUint32(80,part.count,true);
  new Uint8Array(copy,84).set(new Uint8Array(bytes,offset,50*part.count));
  return copy;
}

// A part number only has meaning in its own revision. Follow the actual
// split and join order so an unrelated bore can never lock the wrong body.
export function lineage(operations,total,part) {
  const count=operations.reduce((n,{command:c})=>n+(c.kind==='merge'?1:c.kind==='split'?-1:0),total);
  check(count>=1 && count<=32,'Invalid assembly history.');
  const bodies=Array.from({length:count},()=>[]);
  for (const [index,op] of operations.entries()) {
    const {command:c}=op, i=c.part-1, j=c.other-1;
    if (c.kind==='start') continue;
    check(bodies[i] && ['split','merge','bore'].includes(c.kind),'Unknown revision operation.');
    const edit={index,kind:c.kind};
    if (c.kind==='merge') {
      check(i!==j && bodies[j],'Unknown join target.');
      // Merging two children must not duplicate a prior bore. Opposed
      // split faces are now internal. A bore inherited across a join
      // stays protected but no longer qualifies as a through cutter.
      const merged=new Map();
      for (const e of [...bodies[i],...bodies[j]]){
        const prior=merged.get(e.index);
        merged.set(e.index,prior && prior.side!==e.side ? {...e,internal:true} : e);
      }
      bodies[i]=[...merged.values(),edit];
      bodies.splice(j,1);
    } else if (c.kind==='split') {
      bodies.splice(i,1,...[-1,1].map(side=>[...bodies[i],{...edit,side}]));
    } else bodies[i].push(edit);
  }
  check(bodies.length===total && bodies[part-1],'Part is missing from this revision.');
  return bodies[part-1];
}

export function manualLocks(scan) {
  const {rotation:r,translation:t}=scan.frame;
  const rotate=v=>r.map(row=>dot(row,v));
  const map=p=>plus(t,rotate(p));
  const locks=[];
  for (const item of scan.lineage) {
    if(item.internal) continue;
    const op=scan.operations[item.index], c=op.command;
    if (item.kind==='split') {
      const axis=rotate(c.normal);
      locks.push({type:'plane',name:'Split face',axis,
        center:map(times(c.normal,c.offset+item.side*op.gap/2)),on:true,manual:true});
    }
    if (item.kind==='bore') {
      const [a,b]=c.through.map(map),axis=unit(plus(b,a,-1));
      // The picked endpoints specify a line, not the limits of the cut.
      const mid=scan.bounds.center;
      const center=plus(a,axis,dot(plus(mid,a,-1),axis));
      const d=len(scan.bounds.size);
      locks.push({type:'bore',name:'Design bore',center,axis,radius:c.diameter/2,
        low:-d,high:d,on:true,manual:true,
        through:!scan.lineage.some(l=>l.index>item.index && l.kind==='merge')});
    }
  }
  return locks;
}

export function reviewedFeatures(scan,detected) {
  const locks=manualLocks(scan);
  for (const h of (scan.cylinders||[]).filter(f=>f.cut && f.through)) {
    locks.push({type:'bore',axis:h.axis,center:h.center,radius:h.radius,low:-h.half,high:h.half,
      through:true,on:true,mate:h.mate,clearance:h.clearance,
      name:h.mate?'Bore ↔ part '+h.mate+' · '+h.clearance.toFixed(3)+' mm radial gap':'Fitted bore'});
  }
  const rest=detected.filter(f=>!locks.some(l=>{
    if (l.type!==f.type || Math.abs(dot(l.axis,f.axis))<.99999) return false;
    const d=plus(l.center,f.center,-1), z=dot(d,l.axis);
    return l.type==='plane' ? Math.abs(z)<.001 :
      Math.abs(l.radius-f.radius)<.01 && len(plus(d,l.axis,-z))<.01;
  }));
  return [...locks,...rest];
}

export async function structuralSource(params) {
  const id=params.get('scan'),raw=params.get('part');
  check(guid.test(id) && params.getAll('scan').length===1 && params.getAll('part').length<=1
    && !params.has('id') && (!params.has('part') || /^[1-9]\d?$/.test(raw)),
    'Invalid scan revision or component number.');
  const part=Number(raw);
  const fetchFile=async name=>{
    const response=await fetch('/surface-api/'+id+'/'+name,{cache:'no-store'});
    check(response.ok,'Scan revision unavailable. Return to Scan to CAD and reopen a checked solid.');
    return response;
  };
  const report=await (await fetchFile('report.json')).json();
  const {history:h,audit:a,status}=report, parts=a?.parts;
  check(report.mode==='history' && a?.valid && a.closed && a.badEdges===0 && (
    part ? status==='components' && parts?.length===a.solids && parts[part-1]?.closed &&
        parts[part-1].shells===1 && parts[part-1].badEdges===0 :
      ['solid','edited'].includes(status) && a.solids===1 && !parts),
    'Select exactly one verified solid from the scan revision.');
  const cad=await (await fetchFile('cad.stl')).arrayBuffer();
  check(await hash(cad)===a.meshHash,'The CAD mesh differs from the checked scan revision.');
  const count=new DataView(cad).getUint32(80,true);
  check(cad.byteLength===84+count*50,'Invalid CAD mesh length.');
  if (parts) {
    let n=0;
    for (const p of parts) {
      check(p.start===n && Number.isInteger(p.count) && p.count>0,'Inconsistent assembly ranges.');
      n+=p.count;
    }
    check(n===count,'Assembly and component triangle counts differ.');
  }
  const body=parts?.[part-1], bytes=body?componentBytes(cad,body):cad;
  const mesh=readStl(bytes);
  const box=bounds(mesh.positions);
  const operations=h.operations||[];
  const scan={revision:id,part:part||null,parts:a.solids,name:body?.name||h.title,units:'mm',
    url:'/scan/?case='+id+(part?'&view=parts&part='+part+'&solo=1':''),
    frame:h.frame||{rotation:[[1,0,0],[0,1,0],[0,0,1]],translation:[0,0,0]},
    coordinates:'scanner',sourceHash:report.sourceHash,assemblyHash:a.meshHash,
    stepHash:body?.stepHash||a.sha256,meshHash:body?await hash(bytes):a.meshHash,
    bounds:box,volume:body?.volume??a.volume,triangles:mesh.indices.length/3,operations,
    stock:body?.stock??h.stock,cylinders:body?.cylinders,
    parent:h.parent,fields:h.fields,lineage:part?lineage(operations,a.solids,part):[]};
  check(scan.volume>0 && box.size.every(x=>x>0 && Number.isFinite(x)),'Invalid component dimensions.');
  return {bytes,scan};
}
