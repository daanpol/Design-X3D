import {test} from 'node:test';
import assert from 'node:assert/strict';
import {lineage,manualLocks,componentBytes,reviewedFeatures} from '../wwwroot/scan/structural-source.mjs';

const bore={command:{kind:'bore',part:2,diameter:12,through:[[-4,0,0],[4,0,0]]}};
const split={command:{kind:'split',part:2,normal:[0,1,0],offset:3},gap:.04};
const join={command:{kind:'merge',part:3,other:2}};
function scan(operations,total,part){
  return {operations,lineage:lineage(operations,total,part),
    frame:{rotation:[[0,-1,0],[1,0,0],[0,0,1]],translation:[13,-21,5]},
    bounds:{center:[13,-21,5],size:[16,48,20]}};
}

test('rotated, translated bore and both split planes in scanner mm',()=>{
  const [cut,left]=manualLocks(scan([bore,split],4,2));
  assert.deepEqual(cut.axis,[0,1,0]);
  assert.deepEqual(cut.center,[13,-21,5]);
  assert.equal(cut.radius,6);
  assert.equal(left.center[0],10.02);
  const child=scan([bore,split],4,3);
  assert.equal(manualLocks(child)[1].center[0],9.98);
  const list=reviewedFeatures(child,[{...cut,manual:false,on:false}]);
  assert.equal(list.length,2);
  assert.ok(list.every(f=>f.manual && f.on));
});
test('indices shift after a reverse join, internal faces disappear and a bore stays locked',()=>{
  const ops=[bore,split,join];
  const locks=manualLocks(scan(ops,3,2));
  assert.equal(locks.length,1);
  assert.ok(locks[0].manual && locks[0].on && !locks[0].through);
  assert.deepEqual(manualLocks(scan(ops,3,1)),[]);
  assert.deepEqual(manualLocks(scan(ops,3,3)),[]);
  assert.throws(()=>lineage(ops,3,4));
});
test('selected triangle bytes copied without display transforms or adjacent parts',()=>{
  const bytes=new ArrayBuffer(84+150);
  new DataView(bytes).setUint32(80,3,true);
  new Uint8Array(bytes,134,50).fill(17);
  const copy=componentBytes(bytes,{start:1,count:1});
  assert.equal(new DataView(copy).getUint32(80,true),1);
  assert.deepEqual(new Uint8Array(copy,84),new Uint8Array(50).fill(17));
  assert.throws(()=>componentBytes(bytes,{start:2,count:2}));
  assert.throws(()=>componentBytes(bytes,{start:-1,count:1}));
});
