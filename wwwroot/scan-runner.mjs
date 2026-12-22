import {read} from "./projects.mjs";
import {shape} from "./cage-runner.mjs?v=36";
import {auditGrid} from "./study-runner.mjs?v=36";
import {readStl} from "./mesh.js";
import {digest} from "./seat-record.mjs";
import {screen,scoreVariant} from "./solution-search.mjs?v=36";
import {testPlan,responsePlans,validateScan,sameCells} from "./sensitivity.mjs";

export const geometryFailure=e=>/fold|face inverted|locked surface|protected cell|disconnected|pinched|control path|control points|cage region|cage is locked/i.test(e.message);

export async function scanStep(study,m,run,source,file,signal,progress){
  const scan=study.pendingScan,parent=study.rows.find(t=>t.family===scan.parent);
  validateScan(study,scan);
  const {lc}=scan.site;
  if(!scan.reference){
    const data=await read(parent.id,true);
    if(await digest(data.bytes)!==parent.hash)throw Error("Sensitivity parent geometry changed.");
    const origin=source.cageStep?(await read(source.reference,true)).cage:file.cage;
    const settings={plan:{feedback:{}},parents:[data.cage],scan};
    progress("Selecting separated regions on the editable cage…");
    const {zones}=await shape({m:{g:m.g,zones:m.zones,s:{voids:m.s.voids,surfacePaint:m.s.surfacePaint}},
      cage:file.cage,mesh:readStl(data.bytes),stress:data.fields.stress,origin,settings},signal);
    if(zones.length<2){scan.stop="Fewer than two separated editable regions.";return;}
    progress("WebGPU · measuring the parent on the fixed lattice…");
    const {verification:v}=await auditGrid(m,data.bytes,study.base.frame,file.keys,signal,scan.site);
    const reference=v.checks[lc].probe;
    scoreVariant(study.base,{checks:v.checks,mass:parent.mass});
    if(v.missing||!v.comparison?.length||v.comparison.some(c=>c.added||c.removed)||
       !sameCells(reference,reference)||reference.cells<8){
      scan.stop="Unusable parent probe, contacts or protection mask.";return;
    }
    Object.assign(scan,{reference,zones,pitch:data.cage.pitch,engine:v.engine,checks:v.checks});
    return;
  }
  const i=scan.tests.length,plan=testPlan(scan,i);
  try{
    const {record:t}=await screen(m,run,source,file,plan.family,signal,progress,plan,study.rows,scan);
    const {hash,mass,peak,move,checks,contacts,reasons,audit,engine}=t;
    if(scan.tests.some(q=>q.hash===hash))reasons.push("Repeated perturbation");
    scan.tests.push({hash,mass,peak,move,checks,contacts,reasons,audit,engine,probe:checks[lc].probe});
  }catch(e){
    signal.throwIfAborted();
    if(!geometryFailure(e))throw e;
    scan.tests.push({reasons:[e.message]});
  }
  if(scan.tests.length===2*scan.zones.length){
    const plans=responsePlans(scan);
    if(!plans.length){scan.stop="No valid pair lowered the target mean.";return;}
    (study.scans??={})[scan.generation]=scan;
    (study.generations??=[]).push(plans);
    delete study.pendingScan;
  }
}
