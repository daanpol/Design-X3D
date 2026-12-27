import {inspect,placed,evidence} from './assembly.mjs';
import {details,loadCheck,verify} from './check.mjs';
import {structuralSource} from '../scan/structural-source.mjs';
import {read} from '../projects.mjs';
import {materials,machines} from '../studio.mjs';
import {viewport} from './view.mjs';
import {names,axes,url,analyse,candidate,decision,fromProject,generate,pick,replay,publish} from './study.mjs';

const $=id=>document.getElementById(id);
const put=(id,t)=>$(id).textContent=t;
const fmt=(x,n=2)=>Number.isFinite(x)?x.toFixed(n):'—';
const tag=(name,text,style='')=>{
  const n=document.createElement(name);
  n.textContent=text;
  n.className=style;
  return n;
};
const params=new URLSearchParams(location.search);
const view=viewport($('model'));
let scan,bytes,project,rows=[],stock,spec,selected=0,busy=false,timer,studies=[],token=0;
const cache=new Map();
let showAssembly=true;
const key=()=>['dx3d-57',scan.revision,scan.part,project?.id,project?.version].join('/');
const info=(s,error=false)=>{put('status',s);$('status').classList.toggle('warn',error);};
const locked=()=>{if(project?.settings.lock)$('lock').disabled=true;};
function addCase(force=100,direction=4){
  const row=tag('div','','row');
  row.innerHTML='<label>Force · N<input type="number" step="any" min=".01" max="1000000" required></label>'+
    '<label>Direction<select></select></label><button aria-label="Remove case" type="button">×</button>';
  row.querySelector('input').value=force;
  const dir=row.querySelector('select');
  axes.forEach((s,i)=>dir.add(new Option(s,i)));
  dir.value=direction;
  const remove=row.querySelector('button');
  remove.disabled=!$('loads').children.length;
  remove.onclick=()=>{row.remove();change();};
  $('loads').append(row);
}
function getBrief(){
  const b={part:scan.part,loads:Array.from($('loads').children,r=>[+r.querySelector('input').value,+r.querySelector('select').value])};
  for(const key of ['material','machine','autonomy'])b[key]=$(key).value;
  for(const key of ['role','saving','rise','motion','stress','wall','lock','generation'])b[key]=+$(key).value;
  b.family=b.autonomy==='manual'?$('family').value:'all';
  return b;
}
function setup(settings){
  $('loads').replaceChildren();
  for(const [k,v] of Object.entries(settings)){
    if(k==='loads')v.forEach(pair=>addCase(...pair));
    else if(k!=='part'&&v!=null&&v!=='all'&&$(k))$(k).value=v;
  }
  locked();
  controls();
}
function controls(){
  const b=getBrief(),m=materials[b.material];
  put('properties',m.E/1000+' GPa · ν '+m.nu+' · '+m.density+' g/cm³ · '+machines[b.machine].travel.join(' × ')+' mm');
  $('add').disabled=b.loads.length>=4;
  $('familyLabel').hidden=b.autonomy!=='manual';
  $('genLabel').hidden=b.autonomy==='auto';
  const n=stock.holes.length?6:3;
  const scope=b.autonomy==='manual'?'One selected family':b.autonomy==='guided'?n+' families in one generation':
    'Three generations × '+n+' families';
  put('scope',scope+'. Loads and limits are user inputs. The scan provides no operating loads.');
}
function change(){
  stop();
  $('confirmed').checked=false;
  controls();
  if(rows.length){
    rows=[];
    studies=[];
    cache.clear();
    render();
    put('detail','');
    info('Draft changed. Run again to compare under these limits. Reload to restore the previous local study.');
  }
  selected=0;
  spec=getBrief();
  stock=scan.stock;
  if($('lock').checkValidity())preview(0);
}
function stop(){clearInterval(timer);timer=null;put('play','▶ Replay');}
function links(r){
  const target=$('exports');
  target.replaceChildren();
  if(!r?.id||r.error)return;
  for(const [title,file] of [['FreeCAD','model.FCStd'],['STEP','model.step'],['STL','cad.stl']]){
    const a=tag('a',title+' ↓');
    a.href=url(r.id,file);
    a.download=r.family+'-'+file;
    target.append(a);
  }
}
async function preview(i){
  const version=++token;
  selected=i;
  const r=rows[i];
  $('verify').disabled=busy||!i||!r?.fea;
  details($('check'),r?.comparison,spec);
  evidence($('inspection'),r?.fit);
  $('together').hidden=!r?.fit?.id;
  $('together').setAttribute('aria-pressed',showAssembly);
  $('assemble').hidden=!scan.part||!r?.comparison?.structural||!!r.fit?.id||!!decision(r,rows[0],spec).issues.length;
  $('assemble').disabled=busy;
  if(!busy&&rows.length){
    if(r?.comparison)summary(r);
    else finish();
  }
  links();
  put('title',names[r?.family||'base']);
  put('counter',i?'Generation 0'+(r.generation+1)+'   /   '+fmt(r.saving)+'% saved':'Source   /   Recovered CAD');
  for(const [j,tr] of [...$('rows').children].entries())tr.classList.toggle('active',i===j);
  const el=$('detail');
  el.replaceChildren();
  if(r){
    const d=decision(r,rows[0],spec);
    el.append(tag('div',d.issues.join(' · ')||(r.fea?
      (i?r.comparison?'See the independent structural check below.':'Preliminary limits met. Two-solver verification pending.':'Reference for each load case.'):'Waiting for the WebGPU solve…'),d.issues.length?'warn':'good'));
    if(r.fea){
      for(const [j,c] of r.fea.cases.entries()){
        const [n,a]=spec.loads[j];
        el.append(tag('p',(j+1)+'   /   '+n+' N '+axes[a]+'   ·   '+fmt(c.maxMove,6)+' mm   ·   P99 '+fmt(c.p99,3)+
          ' MPa   ·   peak '+fmt(c.peak,3)+' MPa at ('+c.peakAt.map(x=>fmt(x,1)).join(', ')+') mm   ·   imbalance '+(100*c.imbalance).toExponential(1)+'%'));
      }
      el.append(tag('p',r.fea.solver+'   ·   '+r.fea.cells.toLocaleString('en-US')+' H8 cells   ·   '+fmt(r.fea.h,3)+' mm grid'+
        (r.id?'   ·   STEP readback and STL closed   ·   '+r.cuts.length+' editable cuts':'')));
    }
  }
  $('model').style.visibility='hidden';
  if(r?.error)return;
  try{
    if(i&&!cache.has(r.id))cache.set(r.id,await candidate(r));
    if(version!==token)return;
    if(r?.fit?.id&&showAssembly){
      if(!cache.has(r.fit.id))cache.set(r.fit.id,await placed(r.fit));
      if(version!==token)return;
      const {body,others}=cache.get(r.fit.id);
      view.show(body,stock,spec,others);
      put('counter','Assembly   /   '+fmt(r.saving)+'% lighter component');
    }else view.show(i?cache.get(r.id):bytes,stock,spec);
    $('model').style.visibility='visible';
    links(r);
  }catch(e){if(version===token)info(e.message,true);}
}
function resultFor(r){
  const first=decision(r,rows[0],spec);
  const c=r.comparison;
  if(!c)return {...first,screenStatus:first.status};
  const issues=[...first.issues,...(c.error?[c.error]:c.issues||[])];
  if(r.fit?.error)issues.push(r.fit.error);
  const status=issues.length||!c.structural?'Rejected':r.fit?.id?'Fit checked':'FEA limits met';
  return {...first,screenStatus:first.status,status,issues};
}
function render(){
  $('rows').replaceChildren();
  $('play').disabled=busy||rows.length<2;
  $('report').disabled=busy||!rows.length;
  for(const [i,r] of rows.entries()){
    const tr=tag('tr','',i===selected?'active':'');
    const d=decision(r,rows[0],spec);
    const cell=tag('td','');
    cell.append(tag('button',(i?'0'+(r.generation+1)+'   /   ':'')+names[r.family]));
    tr.append(cell);
    for(const val of [fmt(r.mass,1),i&&!r.error?fmt(r.saving)+'%':'—',
      r.fea?fmt(Math.max(...r.fea.cases.map(c=>c.maxMove)),6):'—',
      i&&d.rise?fmt(Math.max(...d.rise))+'%':'—',r.fea?fmt(Math.max(...r.fea.cases.map(c=>c.p99)),3):'—'])
      tr.append(tag('td',val));
    const result=resultFor(r);
    tr.append(tag('td',result.status,result.issues.length?'warn':i&&r.fea?'good':''));
    tr.onclick=()=>{stop();preview(i);};
    $('rows').append(tr);
  }
}
function report(){
  return {version:'0.60',state:'Simulation only',scan,stock,project:project&&{id:project.id,version:project.version},
    studies,spec,material:materials[spec.material],machine:machines[spec.machine],selected,
    rows:rows.map(r=>({...r,...resultFor(r)}))};
}
function save(){
  try{localStorage.setItem(key(),JSON.stringify(report()));}
  catch{info('The browser could not save this comparison. Download the report before closing.',true);}
}
function finish(){
  const count=rows.slice(1).filter(r=>decision(r,rows[0],spec).status==='Needs verification').length;
  info(count?count+' of '+(rows.length-1)+' cleared the first screen. Select a row for verification details.':
    'No candidate cleared the screen. Select a row to inspect the limiting case.',!count);
}
async function run(){
  if(busy)return;
  if(project&&(await read(project.id))?.version!==project.version)throw Error('Studio changed. Reopen this project to review its latest locks.');
  spec=getBrief();
  stop();
  busy=true;
  $('fields').disabled=true;
  cache.clear();
  rows=[];
  studies=[];
  render();
  await preview(0);
  try{
    for(const generation of spec.autonomy==='auto'?[0,1,2]:[spec.generation]){
      info('Generation 0'+(generation+1)+'   /   Building the cuts, reopening STEP and checking locked volumes…');
      const data=await generate(scan,{...spec,generation});
      stock=data.stock;
      studies.push({generation,id:data.id});
      const start=rows.length;
      if(!start)rows.push({family:'base',mass:data.mass,meshHash:scan.meshHash,stepHash:scan.stepHash});
      rows.push(...data.results.map(r=>({...r,generation})));
      render();
      for(let i=start;i<rows.length;i++){
        const r=rows[i];
        if(r.error)continue;
        info('WebGPU   /   '+names[r.family]+'   ·   '+spec.loads.length+' load cases   ·   '+(i+1)+' of '+rows.length);
        await preview(i);
        try{
          if(i&&!rows[0].fea)throw Error('Baseline unavailable.');
          if(i&&!cache.has(r.id))throw Error('Missing checked CAD mesh.');
          r.fea=await analyse(i?cache.get(r.id):bytes,stock,spec,stock.holes.length?108:80);
        }catch(e){r.failure=e.message;}
        render();
        await preview(i);
      }
      try{
        studies.at(-1).replay=await publish(scan,data.id,[rows[0],...rows.slice(start||1)]);
      }catch(e){console.warn(e.message);}
      if(!rows[0].fea)break;
    }
    await preview(pick(rows,spec));
    finish();
    save();
    if(studies.some(s=>!s.replay))info('Saved in this browser only. Download the comparison before closing.',true);
    const loc=new URL(location.href);
    if(!project&&studies.every(s=>s.replay))loc.searchParams.set('replay',studies.map(s=>s.replay).join(','));
    else loc.searchParams.delete('replay');
    loc.searchParams.delete('checks');
    loc.searchParams.delete('assembly');
    history.replaceState(null,'',loc);
  }finally{busy=false;$('fields').disabled=false;render();$('verify').disabled=!selected||!rows[selected]?.fea;}
}
async function assemble(){
  const index=selected,r=rows[index];
  if(busy||!r?.comparison?.structural||decision(r,rows[0],spec).issues.length)return;
  stop();
  busy=true;
  $('fields').disabled=$('verify').disabled=$('assemble').disabled=true;
  render();
  info('Restoring neighbours, checking interference, measuring clearances and reopening SolidCraft…');
  try{
    r.fit=await inspect(scan,r);
    const loc=new URL(location.href);
    if(loc.searchParams.has('checks')){
      const checks=rows.filter(row=>row!==r&&row.comparison?.id).map(row=>row.comparison.id);
      loc.searchParams.set('checks',[...checks,r.comparison.id].join(','));
      loc.searchParams.set('assembly',r.fit.id);
      history.replaceState(null,'',loc);
    }
    showAssembly=true;
  }catch(e){r.fit={error:e.message};}
  finally{
    busy=false;
    $('fields').disabled=false;
    render();
    await preview(index);
    save();
  }
}

async function verifySelected(){
  const index=selected,r=rows[index];
  if(busy||!r?.fea||!index)return;
  stop();
  busy=true;
  $('fields').disabled=$('verify').disabled=true;
  render();
  try{
    delete r.fit;
    await verify({scan,stock,rows,spec,studies,bytes,index,progress:info});
  }catch(e){r.comparison={error:e.message};}
  finally{
    busy=false;
    $('fields').disabled=false;
    render();
    await preview(index);
    const loc=new URL(location.href);
    loc.searchParams.delete('assembly');
    if(loc.searchParams.has('replay')){
      const ids=rows.filter(row=>row!==r&&row.comparison?.id).map(row=>row.comparison.id);
      if(r.comparison?.id)ids.push(r.comparison.id);
      if(ids.length)loc.searchParams.set('checks',ids.join(','));
      else loc.searchParams.delete('checks');
      history.replaceState(null,'',loc);
    }
    summary(r);
    save();
    $('check').scrollIntoView({block:'nearest'});
  }
}

function summary(r){
  const c=r.comparison;
  if(r.fit?.id)info('Reopened assembly checked. Review the build orientation and bench protocol before printing.');
  else if(r.fit?.error)info(r.fit.error,true);
  else if(c?.structural&&decision(r,rows[0],spec).issues.length)info('The refined analysis met its numerical limits. The earlier screen still has unresolved issues.',true);
  else if(c?.structural)info('Both solvers met the numerical limits. Review assembly fit and process access before considering a build.');
  else info('Independent check rejected. '+(c?.error||c?.issues?.join(' · ')||'Incomplete data.'),true);
}

async function start(){
  if(params.has('project')){
    $('back').href='../studio.html?project='+encodeURIComponent(params.get('project'));
    put('back','← Studio');
    project=await fromProject(params.get('project'),read);
    params.set('scan',project.scan.revision);
    if(project.scan.part)params.set('part',project.scan.part);
  }
  ({scan,bytes}=await structuralSource(params));
  $('back').href=project?'../studio.html?project='+project.id:scan.url;
  if(project)put('back','← Studio');
  if(project&&scan.meshHash!==project.scan.meshHash)throw Error('Studio and Scan to CAD contain different meshes.');
  stock=scan.stock;
  if(!stock)throw Error('Choose a fitted rectangular solid or bored support in Scan to CAD.');
  const plate=!!stock.holes.length;
  put('source',scan.name+' · '+(scan.part?'part '+scan.part+' of '+scan.parts:'one solid')+
    '. Measured scan → fitted '+(plate?'plate and bores':'rectangular stock')+'.');
  put('identity','Observed · scan '+scan.sourceHash.slice(0,12)+' in scanner mm. Recovered · '+scan.triangles.toLocaleString('en-US')+
    ' CAD triangles. STEP '+scan.stepHash.slice(0,12)+'. Revision '+scan.revision+'.');
  put('limits','Inferred · fitted outlines, thickness, hidden closure and possible contacts. User inputs · protected widths, loads, material, process and limits. New cuts are design proposals.');
  put('from',project?'Studio':'Scan to CAD');
  put('revision','REV '+scan.revision.slice(0,8));
  put('size',stock.size.map(s=>fmt(s)).join(' × ')+' mm');
  if(plate){
    put('roleLabel','Loaded sleeve');
    put('lockLabel','Ring width · mm');
    put('roles','Entire sleeve wall loaded. All other bore walls fixed. Full-depth rings remain locked.');
    stock.holes.forEach((h,i)=>$('role').add(new Option((i+1)+' · Ø '+fmt(h.radius*2),i)));
  }else{
    put('roles','Full face fixed. The opposite face carries each load. Both end pads remain locked.');
    const a=stock.axes[stock.size.indexOf(Math.max(...stock.size))].map(Math.abs);
    const k=a.indexOf(Math.max(...a))*2;
    for(const i of [k,k+1])$('role').add(new Option(axes[i],i));
  }
  for(const name of plate?['rails','waist','channel','shoulders','steps','swept']:['spar','twin','flange'])
    $('family').add(new Option(names[name],name));
  const index=scan.cylinders?.findIndex(c=>c.cut&&!c.mate);
  const settings={role:plate?Math.max(index??0,0):+$('role').value,lock:plate?3:6,saving:plate?15:30,rise:plate?15:5,
    loads:plate?[[250,4],[150,3]]:[[200,4],[120,3]],...project?.settings};
  if(project&&![...$('role').options].some(o=>+o.value===settings.role))throw Error('This fixed end differs from the long axis. Keep the saved fixture in Studio.');
  let saved;
  try{saved=JSON.parse(localStorage.getItem(key()));}catch{}
  if(params.has('replay')&&!project)saved=await replay(scan,params.get('replay').split(','));
  const restore=saved?.scan?.meshHash===scan.meshHash&&saved?.scan?.stepHash===scan.stepHash&&saved?.rows?.length;
  if(restore){
    ({rows,stock,studies,spec,selected}=saved);
    setup(spec);
    if(params.has('checks')&&params.has('replay')&&!project){
      const ids=params.get('checks').split(',');
      if(ids.length>rows.length-1)throw Error('Too many comparison records.');
      for(const id of ids)selected=await loadCheck(id,scan,rows,studies);
    }
    if(params.has('assembly')&&params.has('checks')&&!project){
      rows[selected].fit=await inspect(scan,rows[selected],params.get('assembly'));
    }
    render();finish();
    if(rows[selected]?.comparison)summary(rows[selected]);
  }else{
    setup(settings);
    spec=getBrief();
    info('Review the example loads and highlighted interfaces before running a study.');
  }
  await preview(selected);
  $('fields').disabled=false;
  $('brief').oninput=e=>{if(e.target.id!=='confirmed')change();};
  $('brief').onsubmit=e=>{e.preventDefault();run().catch(e=>info(e.message,true));};
  $('add').onclick=()=>{addCase();change();};
  $('fit').onclick=view.fit;
  $('verify').onclick=verifySelected;
  $('assemble').onclick=assemble;
  $('together').onclick=()=>{showAssembly=!showAssembly;preview(selected);};
  for(const name of ['locks','cut'])$(name).onclick=()=>{
    const active=$(name).getAttribute('aria-pressed')!=='true';
    $(name).setAttribute('aria-pressed',active);
    view[name](active);
  };
  $('play').onclick=()=>{
    if(timer){stop();return;}
    put('play','Ⅱ Pause');preview(0);
    timer=setInterval(()=>{if(selected===rows.length-1)stop();else preview(selected+1);},1750);
  };
  $('report').onclick=()=>{
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(report(),null,2)],{type:'application/json'}));
    a.download='screen-'+scan.revision.slice(0,8)+'.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  };
}
start().catch(e=>{put('title','Review required');info(e.message,true);});
