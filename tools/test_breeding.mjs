import assert from "node:assert/strict";
import {breed,frontier,inherit,cohort,plans} from "../wwwroot/breeding.mjs";
import {nextAction} from "../wwwroot/solution-study.mjs";
import {shortlist} from "../wwwroot/solution-search.mjs";

const trial=(family,score,mass,peak,move)=>({family,hash:family,score,mass,peak,move,reasons:[],independent:{},verdict:["Hold"]});
const pool=[trial("taper",.9,10,5,4),trial("transfer",.92,6,6,6),trial("bend",.93,8,4,5),
  trial("ribs",1,9,7,5),trial("fillet",.7,4,1,1)];
pool[4].reasons.push("Contact conflict");
const study={base:{independent:{convergence:{}}},rows:pool};
assert.equal(nextAction(study),null);
const forward=breed(study);
assert.deepEqual(forward,breed({...study,rows:pool.slice().reverse()}));
assert.deepEqual(forward[0].parents,["taper","transfer"]);
assert.ok(forward.every(t=>!t.parents.includes("fillet")&&t.parents[0]!==t.parents[1]));
assert.deepEqual(frontier(pool).map(t=>t.family),["transfer","bend","taper"]);
assert.deepEqual(frontier(pool,"peak").map(t=>t.family),["transfer","bend"]);
assert.deepEqual(breed({rows:[pool[0],{...pool[0],family:"duplicate"}]}),[]);
study.generations=[forward];
assert.equal(nextAction(study).family,forward[0].family);
for(const [i,p] of plans(study,2).entries()){
  const t={...trial(p.family,.9+i/100,i+4,2+i,6-i),...p};
  delete t.independent;
  study.rows.push(t);
}
const g=cohort(study,2);
assert.deepEqual(shortlist(g),["g2-hybrid","g2-trim"]);
assert.equal(nextAction(study).type,"verify");
assert.equal(nextAction(study).family,"g2-hybrid");
g[0].independent={};assert.equal(nextAction(study).family,"g2-trim");
g[1].independent={};assert.equal(nextAction(study),null);
assert.ok(breed(study).every(t=>t.generation===3&&t.parents.every(id=>id.startsWith("g2-"))));
assert.ok(breed(study)[0].strength<forward[0].strength);

// Analytical planar patch. The source remains fixed. Parent displacements
// and mutation use the same normalized pitch, including across reloads.
const patch=z=>({points:[[0,0,z],[1,0,z],[1,1,z],[0,1,z]],faces:[[0,1,2,3]],pitch:2});
const source=patch(0),parents=[patch(1),patch(-1)];
const field={offset:[.1,.1,.1,.1],free:[0,1,1,1],demand:[0,0,1,-1]};
inherit(source,parents,{weight:.6,bias:.1,strength:.5},field);
for(const [i,v] of [0,.15,.25,.05].entries())assert.ok(Math.abs(field.offset[i]-v)<1e-8);
assert.deepEqual(source,patch(0));
assert.deepEqual(parents,[patch(1),patch(-1)]);
parents[1].faces[0].reverse();
assert.throws(()=>inherit(source,parents,forward[0],field),/Incompatible/);
console.log("Passed parent selection, duplicate and conflict rejection, independent round budgets, Pareto ties and locked crossover.");
