import {componentBytes} from '../scan/structural-source.mjs';
import {candidate,url} from './study.mjs';

export async function inspect(scan,r,id){
  if(!id){
    const res=await fetch('/surface-api/convert?mode=history&quads=1200&parent='+scan.revision,{
      method:'POST',headers:{'X-Design-Run':'1','Content-Type':'application/json'},
      body:JSON.stringify({redesignFit:r.comparison.id})});
    if(!res.ok)throw Error('Local assembly check unavailable.');
    id=(await res.json()).id;
  }
  const fit=await (await fetch(url(id,'report.json'),{cache:'no-store'})).json();
  if(fit.status!=='assembled')throw Error(fit.reason||'Reassembly unavailable.');
  if(fit.parent!==scan.revision||fit.sourceHash!==scan.sourceHash||fit.candidate!==r.id||
      fit.comparison!==r.comparison.id||fit.replacement.stepHash!==r.stepHash||
      fit.layout.length!==scan.parts||!fit.layout[scan.part-1].changed)
    throw Error('This assembly belongs to a different candidate.');
  return {...fit,id};
}

export async function placed(fit){
  const bytes=await candidate(fit);
  const items=fit.layout.map(p=>({changed:p.changed,bytes:componentBytes(bytes,p)}));
  return {body:items.find(p=>p.changed).bytes,others:items.filter(p=>!p.changed).map(p=>p.bytes)};
}

export function evidence(el,fit){
  el.replaceChildren();
  el.hidden=!fit;
  if(!fit)return;
  const add=(name,t,parent=el,cls='')=>{
    const item=document.createElement(name);
    item.textContent=t;item.className=cls;parent.append(item);
    return item;
  };
  if(fit.error){add('div','Assembly withheld · '+fit.error,el,'warn');return;}
  const range=a=>Math.min(...a).toFixed(3)+'–'+Math.max(...a).toFixed(3);
  const line=add('div','',el,'between');
  add('h2','Assembly inspection',line);
  const links=add('div','',line,'buttons');
  for(const [text,file] of [['FreeCAD','model.FCStd'],['STEP','model.step'],['STL','cad.stl'],
     ['SolidCraft','model.sc'],['Full kit','parts.zip']]){
    if(file==='model.sc'&&fit.solidcraft!=='imported')continue;
    const a=add('a',text+' ↓',links);
    a.href=url(fit.id,file);a.download='assembly-'+file;
  }
  add('p',fit.layout.length+' closed solids · '+fit.pairs.length+' clear pairs · minimum gap '+
    Math.min(...fit.pairs.map(p=>p.distance)).toFixed(3)+' mm · minimum profile spacing '+
    fit.process.spacing.toFixed(3)+' mm · thickness '+fit.process.thickness.toFixed(3)+' mm');
  for(const m of fit.mates){
    add('p','Part '+m.mate+'   /   radial clearance bounds '+m.mouthGaps.map(range).join(' and ')+
      ' mm · head gap '+range(m.headGap)+' mm');
  }
  add('p','FreeCAD retains replacement cuts. SolidCraft assembly '+fit.solidcraft+
    ', replacement '+fit.partSolidcraft+'. Imported bodies have no feature history. The kit includes both models and reports.');
  if(fit.bench){
    const detail=add('details','');
    add('summary','Bench kit · paired STLs, predictions and blank test log',detail);
    for(const a of fit.bench.articles)add('p',a.name+' · '+a.dimensions.map(x=>x.toFixed(3)).join(' × ')+' mm · bed aligned',detail);
    for(const t of fit.bench.targets){
      const f=v=>v==null?'repeat check':v.toFixed(4)+' µm';
      add('p',t.part+' · case '+t.case+' · sleeve motion along force · WebGPU '+f(t.projectedUm.webgpu)+
          ' · NGSolve '+f(t.projectedUm.ngsolve),detail);
    }
    add('p','Use the bench folder in the full kit. Print geometry is rotated to the fitted base. Predictions assume the simulated material and exact fixture.',detail);
  }
  add('p',fit.process.build+' No print or physical test recorded.',el,'warn');
}
