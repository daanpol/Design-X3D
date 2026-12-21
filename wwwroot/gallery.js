import {families,galleryRows,designs} from "./families.mjs";
import {structureView} from "./structure-view.js";
import {readStl} from "./mesh.js";

const $=id=>document.getElementById(id);
function element(tag,text){
  const node=document.createElement(tag);node.textContent=text;return node;
}
let camera;
export function thumbnail(g,payload){
  // Reuse a single offscreen WebGL context. Only an immutable thumbnail
  // is needed for browsing, not twenty resident high-resolution meshes.
  if(!camera){
    const c=document.createElement("canvas");
    c.id="photograph";c.setAttribute("aria-hidden","true");document.body.append(c);
    camera=structureView(c,()=>{});
  }
  if(payload.bytes)camera.surface(g,readStl(payload.bytes),false);
  else camera.show(g,payload.final.mask,[],null,1,true);
  return camera.preview();
}

export function galleryView(open,toggle){
  for(const [i,[label]] of families.entries())$("group").add(new Option(label,i));
  for(const id of ["group","ordering","pass"])$(id).onchange=()=>toggle(true);
  $("browse").onclick=()=>toggle(true);
  $("inspect").onclick=()=>toggle(false);
  let last;
  return function render(run,row,show,busy,active,best,edits){
    const visible=run?.brief.goal==="gallery";
    show=visible&&show;
    $("galleryBar").hidden=!visible;
    $("gallery").hidden=!show;
    $("inspector").hidden=!!show;
    if(!visible)return;
    const generation=run.from;
    if(last!==run.id){
      $("group").value="";$("pass").checked=false;$("ordering").value="family";
      last=run.id;
    }
    $("browse").setAttribute("aria-pressed",!!show);
    $("inspect").setAttribute("aria-pressed",!show);
    $("inspect").disabled=!row||busy;
    $("back").hidden=!generation;
    $("back").disabled=busy;
    $("develop").disabled=busy||!active||!row?.recipe||!!row.error||!!row.duplicate;
    $("develop").textContent=row?.recipe?"Develop "+row.recipe.name+" →":"Develop selected →";
    $("lineage").textContent=!active?"Archived study. The brief changed. Start a new study to use the current brief.":
      run.edits!==edits?"Earlier layout. Develop starts a new study with all "+edits+" current manual edits locked.":
      busy?"The gallery updates after every solve. Stop to inspect a design, then resume at the next unfinished step.":
      generation?"Derived from "+generation.recipe.name+" · generation "+generation.depth+" · "+edits+" manual edits locked.":
      "Choose a shape to inspect. Develop runs four new searches guided by its material layout.";
    if(!show)return;
    const all=galleryRows(run);
    const count=designs(generation?.recipe).length;
    const verified=all.filter(x=>x.item.checked),good=verified.filter(x=>!x.item.reasons.length);
    const failed=run.items.filter(x=>x.error).length;
    const duplicates=run.items.filter(x=>x.duplicate).length;
    const done=run.items.filter(x=>!x.reference).length+duplicates+run.items.filter(x=>x.kind==="voxel"&&x.error).length;
    $("galleryLabel").textContent=(generation?"DESIGN LINEAGE":"SHAPE EXPLORATION")+"   /   "+run.brief.keep+"% KEEP   /   "+run.brief.material.toUpperCase();
    $("galleryTitle").textContent=generation?generation.recipe.name+" · variations":"Design families";
    $("counts").textContent=all.length+" distinct "+(all.length===1?"topology":"topologies")+"   /   "+verified.length+" solid"+(verified.length===1?"":"s")+" rechecked   /   "+good.length+" meet brief"+
      (duplicates?"   /   "+duplicates+" near-duplicates hidden":"")+(failed?"   /   "+failed+" failed":"");
    $("progress").firstChild.style.width=100*done/(count*2)+"%";
    $("galleryNote").textContent="Each design has its own FEA. Cards show the lightest passing finish when available. Only rechecked solids can be accepted. The star marks the lightest eligible solid.";
    const group=$("group").value,order=$("ordering").value;
    const items=all.filter(({base,item})=>(group===""||base.recipe.group===+group)&&
      (!$("pass").checked||item.checked&&!item.reasons.length));
    if(order!=="family")items.sort((a,b)=>a.item[order]-b.item[order]);
    const cards=$("cards");
    cards.replaceChildren();
    for(const {base,item,solid} of items){
      const recipe=base.recipe;
      const btn=element("button","");btn.type="button";btn.disabled=busy;
      btn.dataset.id=item.id;
      btn.setAttribute("aria-pressed",row?.id===base.id||row?.parent===base.id);
      const top=element("span",families[recipe.group][0]+"  /  "+String(all.findIndex(x=>x.base===base)+1).padStart(2,"0"));
      const pass=item.checked&&!item.reasons.length;
      const badge=element("b",solid?.error?"Failed":!item.checked?"Voxel FEA":pass?"Meets brief":"Outside");
      badge.className=pass?"good":item.checked||solid?.error?"issue":"";
      top.append(badge);
      const pic=new Image();pic.alt="";pic.src=item.preview;
      const label=recipe.child==null?recipe.name:recipe.name.split(" / ")[1];
      const name=element("strong",(item.id===best?.id?"★ ":"")+label);
      const stats=element("span",item.mass.toFixed(1)+" g");
      stats.append(element("b",item.move.toFixed(4)+" mm"));
      btn.title=[solid?.error,...item.reasons,base.nearest==null?null:"Nearest earlier layout differs by "+(100*base.nearest).toFixed(1)+"%"].filter(Boolean).join(" · ");
      btn.append(top,pic,name,stats);
      btn.onclick=()=>open(item.id);
      cards.append(btn);
    }
    if(!items.length)cards.append(element("p",busy&&!all.length?"Solving the first load paths…":"No designs match these filters."));
  };
}
