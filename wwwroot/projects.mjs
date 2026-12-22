import {defaults} from "./studio.mjs";

let opening;
function open(){
  if(!opening)opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open("design-x3d-workspace",1);
    req.onupgradeneeded=()=>{
      req.result.createObjectStore("projects",{keyPath:"id"});
      req.result.createObjectStore("files");
    };
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return opening;
}
export async function read(key,file=false){
  const name=file?"files":"projects";
  const store=(await open()).transaction(name).objectStore(name);
  return new Promise((resolve,reject)=>{
    const req=key?store.get(key):store.getAll();
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
}

// Commit metadata and its new immutable payload together. A second tab with
// a stale project must reload instead of overwriting newer edits or decisions.
export async function save(p,key,value){
  const db=await open();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(["projects","files"],"readwrite");
    const table=tx.objectStore("projects"),req=table.get(p.id);
    let conflict=false;
    const updated={...p,version:p.version+1,updated:Date.now()};
    req.onsuccess=()=>{
      if((req.result?.version??0)!==p.version){conflict=true;tx.abort();return;}
      if(Array.isArray(key))for(const [id,payload] of key)tx.objectStore("files").add(payload,id);
      else if(key)tx.objectStore("files").add(value,key);
      table.put(updated);
    };
    tx.oncomplete=()=>resolve(updated);
    tx.onabort=()=>reject(conflict?Error("A newer revision exists in another tab. Reload before continuing."):tx.error||Error("Storage unavailable."));
  });
}
export async function create(seed,demo=false){
  const id=crypto.randomUUID(),brief=defaults(seed.s);
  if(demo)brief.autonomy=2;
  if(demo==="frontier"||demo==="evolve"){
    brief.keep=48;
    brief.goal="frontier";
    if(demo==="evolve")brief.organic=true;
    brief.save=30;
    brief.move=.25;
    brief.peakLimit=null;
  }
  if(demo==="surface"){
    brief.keep=43;
    brief.goal="surface";
  }
  if(demo==="gallery"||demo==="sculpt"||demo==="optimise"){
    brief.keep=48;
    brief.goal="gallery";
  }
  const p={id,name:seed.sourceName,demo,version:0,brief,edits:[],runs:[],selected:null,accepted:null};
  return save(p,id,seed);
}
