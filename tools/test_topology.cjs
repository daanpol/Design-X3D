/* Run with node tools/test_topology.cjs. No third-party packages. */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const worker = fs.readFileSync(path.join(__dirname, "../wwwroot/optimise.js"), "utf8");
const {K, optimise, solve} = vm.runInNewContext(worker + "\n;({K, optimise, solve})", {self:{}});
const near = (a,b,tol=1e-8) => assert.ok(Math.abs(a-b)<tol, a + " != " + b);

// A uniform uniaxial strain with free transverse contraction. For a unit
// square, traction = 1, each end node carries half the total force.
const displacement = [0,0,1,0,1,-.3,0,-.3];
const exact = [-.5,0,.5,0,.5,0,-.5,0];
for (let i=0;i<8;i++) {
  let load = 0;
  for (let j=0;j<8;j++) {
    near(K[8*i+j],K[8*j+i]);
    load += K[8*i+j]*displacement[j];
  }
  near(load,exact[i]);
}

// Solve a tridiagonal system with known solution. Also exercise the full band.
const N = 49*25*2, width = 54;
const matrix = new Float64Array(N*width), rhs = new Float64Array(N);
const expected = Array.from({length:N},(_,i)=>Math.sin(i*.25));
for (let i=0;i<N;i++) {
  for (const [offset,val] of [[0,5],[1,-1],[53,-.25]]) {
    if (i<offset) continue;
    matrix[i*width+offset] = val;
    rhs[i] += val*expected[i-offset];
    if (offset) rhs[i-offset] += val*expected[i];
  }
}
solve(matrix,rhs);
rhs.forEach((v,i)=>near(v,expected[i]));

for (const [support,point,hole,fraction] of [
  ["edge",[48,12],0,.44],["ends",[24,24],0,.4],["edge",[48,8],4,.3]
]) {
  const frames = [];
  optimise({support,point,hole,fraction,radius:2.25}, frame => frames.push(frame));
  const result = frames.at(-1);
  assert.ok(result.done && result.compliance > 0 && result.compliance < frames[0].compliance);
  for (const {rho} of frames) {
    near(rho.reduce((a,b)=>a+b)/rho.length,fraction,1e-7);
    rho.forEach((v,i)=>{
      const x = i%48, y = Math.floor(i/48);
      assert.ok(v>=0 && v<=1);
      if (Math.hypot(x-23.5,y-11.5)<hole) assert.equal(v,0);
      if (support==="ends") near(v,rho[y*48+47-x],1e-5);
    });
  }
}
console.log("Passed element, solver, symmetry, exclusion and budget checks.");
