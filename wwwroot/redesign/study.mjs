import {machines} from '../studio.mjs';
import {hash} from '../surface/geometry.mjs';

export const names={base:'Recovered solid',spar:'Hollow spar',twin:'Twin cell',flange:'Open I-section',
  rails:'Twin rails',waist:'Scalloped waist',channel:'Side channels',shoulders:'Clipped corners',steps:'Stepped ends',swept:'Swept shoulders'};
export const axes=['−X','+X','−Y','+Y','−Z','+Z'];
export function url(id,file){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))throw Error('Invalid local revision.');
  return '/surface-api/'+id+'/'+file;
}
export async function candidate(row){
  const res=await fetch(url(row.id,'cad.stl'),{cache:'no-store'});
  if(!res.ok)throw Error('Missing local candidate.');
  const bytes=await res.arrayBuffer();
  if(await hash(bytes)!==row.meshHash)throw Error('The saved CAD mesh changed. Rebuild the design.');
  return bytes;
}
export async function generate(scan,brief){
  const path='/surface-api/convert?mode=history&quads=1200&parent='+scan.revision;
  const r=await fetch(path,{method:'POST',headers:{'X-Design-Run':'1','Content-Type':'application/json'},
    body:JSON.stringify({redesign:brief})});
  if(!r.ok)throw Error('Generation failed. Check the local FreeCAD worker and source revision.');
  const {id}=await r.json();
  const data=await (await fetch(url(id,'report.json'),{cache:'no-store'})).json();
  if(data.status!=='generated')throw Error(data.reason||'Missing checked geometry.');
  if(data.parent!==scan.revision||data.sourceStep!==scan.stepHash||data.brief.part!==scan.part)
    throw Error('A different source revision was returned.');
  return {...data,id};
}
export function analyse(bytes,stock,brief,res){
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./worker.mjs',import.meta.url),{type:'module'});
    const done=r=>{clearTimeout(timer);worker.terminate();r.error?reject(Error(r.error)):resolve(r);};
    const timer=setTimeout(()=>done({error:'WebGPU timed out.'}),240000);
    worker.onmessage=e=>done(e.data);
    worker.onerror=e=>done({error:e.message||'Unable to start the WebGPU worker.'});
    worker.postMessage({bytes,stock,brief,res});
  });
}

// Never promote a screen to an accepted design, even when every scalar clears its limit.
export function decision(row,baseline,spec){
  const issues=[];
  if(row.error||row.failure)return {status:'Rejected',issues:[row.error||row.failure]};
  if(!row.fea)return {status:'Pending',issues};
  const reference=row===baseline;
  const cases=row.fea.cases;
  const fail=msg=>issues.push(msg);
  if(!reference&&row.saving<spec.saving)fail('Saving below '+spec.saving+'%');
  if(!reference&&spec.machine==='mill'&&['spar','twin','channel'].includes(row.family))
    fail('Enclosed cut requires a separate tool access plan');
  if(!cases||cases.length!==spec.loads.length||baseline.fea?.cases?.length!==spec.loads.length)
    return {status:'Rejected',issues:['Incomplete load comparison']};
  const rise=[];
  for(const [i,c] of cases.entries()){
    const k='Case '+(i+1)+' ';
    const b=baseline.fea.cases[i];
    if(![c.maxMove,c.p99,c.peak,c.relative,c.imbalance,b.maxMove].every(Number.isFinite)||b.maxMove<=0||
       !(c.maxMove>0&&c.p99>0&&c.peak>=c.p99)||c.relative>.001||c.imbalance>=.01)fail(k+'inconclusive equilibrium');
    const change=100*(c.maxMove/b.maxMove-1);
    rise.push(change);
    if(!reference&&change>spec.rise)fail(k+'motion +'+change.toFixed(2)+'% exceeds '+spec.rise+'%');
    if(c.maxMove>spec.motion)fail(k+'exceeds '+spec.motion+' mm');
    if(c.p99>=spec.stress)fail(k+'P99 at or above '+spec.stress+' MPa');
  }
  return {issues,rise,status:issues.length?'Rejected':reference?'Reference':'Needs verification'};
}

export async function publish(scan,id,rows){
  const screens=rows.map(({id,fea,failure})=>({id,fea,failure}));
  const r=await fetch('/surface-api/convert?mode=history&quads=1200&parent='+scan.revision,{
    method:'POST',headers:{'X-Design-Run':'1','Content-Type':'application/json'},
    body:JSON.stringify({redesignRecord:{id,screens}})});
  if(!r.ok)throw Error('Local replay storage unavailable.');
  const saved=await r.json();
  const data=await (await fetch(url(saved.id,'report.json'))).json();
  if(data.status!=='screen'||data.study!==id)throw Error(data.reason||'Local replay unavailable.');
  return saved.id;
}

export async function replay(scan,keys){
  const rows=[],studies=[];
  let stock,spec;
  if(keys.length>3)throw Error('Too many generations.');
  const get=async id=>(await fetch(url(id,'report.json'),{cache:'no-store'})).json();
  for(const key of keys){
    const log=await get(key);
    if(log.status!=='screen'||log.parent!==scan.revision)throw Error('Unexpected screen source.');
    const data=await get(log.study);
    if(data.status!=='generated'||data.sourceStep!==scan.stepHash||data.parent!==scan.revision||
       data.brief.part!==scan.part)throw Error('The saved generation uses a different source.');
    const {generation}=data.brief;
    if(!spec){
      spec=data.brief;
      stock=data.stock;
      rows.push({family:'base',mass:data.mass,meshHash:scan.meshHash,stepHash:scan.stepHash,...log.screens[0]});
    }else if(JSON.stringify({...spec,generation})!==JSON.stringify(data.brief)||
        JSON.stringify(rows[0].fea)!==JSON.stringify(log.screens[0].fea))
      throw Error('A generation changed the brief or its baseline.');
    studies.push({generation,id:log.study,replay:key});
    data.results.forEach((r,i)=>rows.push({...r,generation,...log.screens[i+1]}));
  }
  return {scan,spec,stock,rows,studies,selected:pick(rows,spec)};
}

export function pick(rows,spec){
  return rows.map((r,i)=>({i,d:decision(r,rows[0],spec),r})).slice(1)
    .filter(x=>x.r.fea).sort((a,b)=>a.d.issues.length-b.d.issues.length||
      (a.d.issues.length?Math.max(...(a.d.rise||[Infinity]))-Math.max(...(b.d.rise||[Infinity])):a.r.mass-b.r.mass))[0]?.i||0;
}

export async function fromProject(id,read){
  const p=await read(id),seed=await read(id,true);
  if(!p||!seed?.scan?.stock||!seed.source||await hash(seed.source)!==seed.scan.meshHash)
    throw Error('The saved project needs an intact registered stock.');
  const {s,scan,features}=seed,b=p.brief;
  if(p.edits.length||p.accepted||s.marks.length||features.some(f=>f.on&&!f.padDepth&&!f.through))
    throw Error('Custom protections or edits need a dedicated design route. Your saved geometry stays locked.');
  if(scan.stock.holes.length||s.fixed<0||s.loaded!==(s.fixed^1)||s.extra.some(e=>e.face!==-1)||
      b.loads.some((l,i)=>i&&l.face!==-1))
    throw Error('Only opposite ends and a single common traction patch transfer from this workspace. Keep this study in Studio.');
  if(b.peakLimit!=null||b.goal!=='mass'||b.travel.some((v,i)=>v!==machines[b.machine].travel[i]))
    throw Error('This custom goal, peak limit or envelope requires Studio. Its constraints stay intact.');
  return {scan,version:p.version,id,settings:{material:b.material,machine:b.machine,role:s.fixed,
    lock:s.endPads?.depth,saving:b.save,motion:b.move,autonomy:['manual','guided','auto'][b.autonomy],
    loads:b.loads.map(l=>[l.force,l.direction])}};
}
