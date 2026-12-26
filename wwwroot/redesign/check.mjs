import {analyse,candidate,url} from './study.mjs';

export async function verify({scan,stock,rows,spec,studies,bytes,index,progress}){
  const r=rows[index];
  const study=studies.find(s=>s.generation===r.generation).id;
  const design=await candidate(r);
  const levels=stock.holes.length?[162,216]:[120,160];
  const request={study,candidate:r.id,source:[],design:[]};
  for(const [key,input] of [['source',bytes],['design',design]]){
    for(const res of levels){
      progress('WebGPU   /   '+key+'   ·   '+res+' cells across   ·   '+spec.loads.length+' cases');
      request[key].push(await analyse(input,stock,spec,res));
    }
  }
  progress('NGSolve   /   Reopening both STEP files and solving two quadratic tetrahedral meshes per solid…');
  const response=await fetch('/surface-api/convert?mode=history&quads=1200&parent='+scan.revision,{
    method:'POST',headers:{'X-Design-Run':'1','Content-Type':'application/json'},
    body:JSON.stringify({redesignCheck:request})});
  if(!response.ok)throw Error('Independent solver unavailable or timed out.');
  const result=await response.json();
  return loadCheck(result.id,scan,rows,studies);
}

export async function loadCheck(id,scan,rows,studies){
  const c=await (await fetch(url(id,'report.json'),{cache:'no-store'})).json();
  if(c.status!=='comparison')throw Error(c.reason||'No structural comparison.');
  const index=rows.findIndex(r=>r.id===c.candidate);
  if(index<1||c.parent!==scan.revision||c.models.source.stepHash!==scan.stepHash||
     c.models.design.stepHash!==rows[index].stepHash||
     !studies.some(s=>s.id===c.study&&s.generation===rows[index].generation))
    throw Error('A comparison belongs to another design or a different brief.');
  rows[index].comparison={...c,id};
  return index;
}

const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—';
export function details(panel,c,spec){
  panel.replaceChildren();
  panel.hidden=!c;
  if(!c)return;
  const add=(name,t,parent=panel,style='')=>{
    const el=document.createElement(name);
    el.className=style;
    el.textContent=t;
    parent.append(el);
    return el;
  };
  add('h2','Independent structural check');
  if(c.error){add('p','Rejected · '+c.error,panel,'warn');return;}
  add('p',c.structural?'Refinement and agreement limits met. Fit and manufacturing checks remain open.':
    'Rejected · '+c.issues.join(' · '),panel,c.structural?'good':'warn');
  const scroll=add('div','',panel,'scroll');
  const table=add('table','',scroll);
  const header=add('tr','',add('thead','',table));
  for(const label of ['Solver / case','Reference · mm','Design · mm','Rise','P99 · MPa','Peak · MPa','Mesh Δ u / P99','Solver Δ u / P99'])
    add('th',label,header);
  for(const r of c.rows.filter(r=>r.part==='design')){
    const base=c.rows.find(b=>b.part==='source'&&b.solver===r.solver&&b.case===r.case);
    const tr=add('tr','',table);
    const pair=(x,y)=>fmt(x)+' / '+fmt(y)+'%';
    for(const cell of [(r.solver==='webgpu'?'WebGPU':'NGSolve')+'   /   '+r.case,fmt(base.motion,6),fmt(r.motion,6),
      fmt(r.rise)+'%',fmt(r.p99,3),fmt(r.peak,3),pair(r.refineMove,r.refineP99),
      r.crossMove==null?'Reference':pair(r.crossMove,r.crossP99)])add('td',cell,tr);
  }
  for(const key of ['webgpu','ngsolve']){
    const series=c.models.design[key];
    const counts=part=>c.models[part][key].map(s=>s.cells.toLocaleString('en-US')).join(' → ');
    add('p',series[1].solver+' · baseline '+counts('source')+' · design '+counts('design')+' elements');
  }
  add('p','Mesh limits 3% motion / 10% P99 · solver limits 10% / 20% · rise ≤ '+spec.rise+'% in every case · reaction imbalance < 1%');
  const summary=add('details','');
  add('summary','Peak locations, support reactions and sampling',summary);
  for(const part of ['source','design'])for(const key of ['webgpu','ngsolve']){
    for(const m of c.models[part][key]){
      const txt=m.corrected?' · '+m.corrected+' bore samples corrected within '+fmt(m.depth,5)+' mm':'';
      add('p',part+' · '+m.solver+' · '+m.cells+' elements'+txt,summary);
      for(const [i,v] of m.cases.entries())
        add('p','Case '+(i+1)+' · peak '+fmt(v.peak,3)+' MPa at ('+v.peakAt.map(x=>fmt(x,2)).join(', ')+') mm · reaction ('+
          v.reaction.map(x=>fmt(x,3)).join(', ')+') N · imbalance '+(100*v.imbalance).toExponential(2)+'%',summary);
    }
  }
}
