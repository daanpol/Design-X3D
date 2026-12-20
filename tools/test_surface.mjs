import assert from "node:assert/strict";
import {fit, example, flightWing, refit, subdivide, errors, evaluate, parseObj, toObj} from "../wwwroot/surface.mjs";

const wing=flightWing();
const aligned=fit(parseObj(toObj(wing.source),"aligned.obj"));
assert.ok(aligned.points.every((p,i)=>p[0]===aligned.points[i%aligned.cols][0]));
assert.deepEqual(refit(wing).points[31],wing.points[31]);
const station=evaluate(wing,1,3,[.5],[0,.5,1]);
assert.ok(station.points.every(p=>Math.abs(p[0])<1e-7));
assert.ok(Math.abs(station.points[1][2]-1.665)<.002);

for(const kind of ["fairing","wing","saddle"]){
  const grid=example(kind), original=structuredClone(grid);
  const obj=toObj(grid);
  assert.deepEqual(parseObj(obj,grid.name),grid);
  // Face order and interior vertex numbering do not define the grid.
  const lines=obj.trim().split("\n");
  const faces=lines.filter(line=>line.startsWith("f ")).reverse();
  const vertices=lines.filter(line=>line.startsWith("v "));
  [vertices[3],vertices[7]]=[vertices[7],vertices[3]];
  const renumber=face=>face.replace(/\b(4|8)\b/g,n=>n==="4"?"8":"4");
  assert.deepEqual(parseObj([...vertices,...faces.map(renumber)].join("\n"),grid.name),grid);
  assert.throws(()=>parseObj(lines.slice(0,-1).join("\n"),"hole"));
  assert.throws(()=>parseObj(obj+"f 1 2 3\n","triangle"));
  const coarse=fit(grid);
  assert.equal(coarse.points.length,35);
  const refined=subdivide(coarse);
  assert.equal(refined.points.length,77);
  assert.ok(Math.abs(errors(refined).rms-errors(coarse).rms)<1e-10);
  const fine=refit(refined);
  if(kind==="fairing"){
    assert.ok(errors(coarse).rms<.387 && errors(fine).rms<.014);
    assert.ok(errors(fine).max<.037);
  }
  assert.ok(errors(fine).rms<errors(coarse).rms);
  const moved={...coarse,points:structuredClone(coarse.points),pins:[0,17]};
  moved.points[17][2]+=9.25;
  assert.deepEqual(refit(moved).points[17],moved.points[17]);
  const child=subdivide(moved);
  assert.ok(child.pins.includes(0)&&child.pins.length>2);
  const constrained=refit({...child,fairness:95});
  for(const key of child.pins)assert.deepEqual(constrained.points[key],child.points[key]);
  const deep=subdivide(child);
  const before=evaluate(moved,48,29), after=evaluate(deep,48,29);
  assert.ok(before.points.every((p,i)=>p.every((v,k)=>Math.abs(v-after.points[i][k])<1e-10)));
  assert.throws(()=>subdivide(deep));
  assert.deepEqual(grid,original);
  console.log(kind,"RMS (mm)",errors(coarse).rms,"→",errors(fine).rms);
}
