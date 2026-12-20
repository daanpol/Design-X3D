// Plane-stress SIMP. All quantities are normalised (E = thickness = |F| = 1).
// 48 × 24 squares, X-fastest densities. Number nodes along Y for a narrow band.
const nx = 48, ny = 24, count = nx*ny;
const dof = (x,y) => 2*((ny+1)*x+y);
const n = 2*(nx+1)*(ny+1), band = 2*(ny+2)+2;
const vector = length => new Float64Array(length);

// Integrate B' D B at 2x2 Gauss points on a square with nodes counterclockwise.
function elementMatrix() {
  const K = vector(64), nu = .3;
  const g = 1/Math.sqrt(3);
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
  for (const x of [-g,g]) for (const y of [-g,g]) {
    const B = corners.flatMap(([a,b]) => {
      const dx = a*(1+b*y)/4, dy = b*(1+a*x)/4;
      return [[dx,0,dy],[0,dy,dx]];
    });
    B.forEach(([a,b,c],i) => B.forEach(([d,e,f],j) => {
      K[8*i+j] += (a*d+b*e+nu*(a*e+b*d)+(1-nu)*c*f/2)/(1-nu*nu);
    }));
  }
  return K;
}

const K = elementMatrix();
const elements = Array.from({length:count}, (_,e) => {
  const a = dof(e%nx,Math.floor(e/nx)), b = a+2*(ny+1);
  return [a,a+1,b,b+1,b+2,b+3,a+2,a+3];
});

// In-place band Cholesky. A[i*band + i-j] stores the lower triangle.
function solve(A,b) {
  for (let i=0;i<n;i++) {
    const base = i*band, start = Math.max(0,i-band+1);
    for (let j=start;j<=i;j++) {
      const ij = base+i-j;
      let s = A[ij];
      for (let d=1;d<=j-start;d++) s -= A[ij+d]*A[j*band+d];
      if (j === i) {
        if (!(s>0)) throw Error("The supports leave an unstable model.");
        A[base] = Math.sqrt(s);
      } else {
        A[ij] = s/A[j*band];
        b[i] -= A[ij]*b[j];
      }
    }
    b[i] /= A[base];
  }
  for (let i=n-1;i>=0;i--) {
    for (let j=i+1;j<Math.min(n,i+band);j++) b[i] -= A[j*band+j-i]*b[j];
    b[i] /= A[i*band];
  }
}

function analyse(rho, fixed, load) {
  const A = vector(n*band), u = vector(n), benefit = vector(count);
  const floor = 1e-6;
  for (let e=0;e<count;e++) {
    const E = floor + (1-floor)*rho[e]**3, map = elements[e];
    for (let i=0;i<8;i++) {
      const row = map[i];
      if (fixed[row]) continue;
      for (let j=0;j<8;j++) {
        const col = map[j];
        if (row >= col && !fixed[col]) A[row*band+row-col] += E*K[8*i+j];
      }
    }
  }
  for (let i=0;i<n;i++) if (fixed[i]) A[i*band] = 1;
  u[load] = -1;
  solve(A,u);
  let energy = 0;
  for (let e=0;e<count;e++) {
    const map = elements[e];
    let ce = 0;
    for (let i=0;i<8;i++) for (let j=0;j<8;j++) ce += u[map[i]]*K[8*i+j]*u[map[j]];
    benefit[e] = 3*(1-floor)*rho[e]**2*Math.max(0,ce);
    energy += (floor+(1-floor)*rho[e]**3)*ce;
  }
  if (!(energy>0) || Math.abs(energy+u[load])>1e-5*energy) throw Error("Energy balance failed.");
  return {benefit, compliance:-u[load]};
}

function optimise({support, point, fraction, radius, hole}, send) {
  const fixed = new Uint8Array(n), load = dof(...point)+1;
  if (support === "edge") fixed.fill(1,0,2*(ny+1));
  else fixed[0] = fixed[1] = fixed[dof(nx,0)+1] = 1;
  const solid = new Uint8Array(count), empty = new Uint8Array(count);
  const neighbours = elements.map((_,e) => {
    const x = e%nx, y = Math.floor(e/nx);
    const dist = (a,b) => Math.hypot(x+.5-a,y+.5-b);
    solid[e] = dist(...point)<2 || (support==="ends" && Math.min(dist(0,0),dist(nx,0))<2);
    empty[e] = dist(nx/2,ny/2)<hole;
    if (empty[e] && solid[e]) throw Error("Move the load clear of the centre opening.");
    const list = [];
    for (let i=Math.max(0,x-4);i<=Math.min(nx-1,x+4);i++)
      for (let j=Math.max(0,y-4);j<=Math.min(ny-1,y+4);j++) {
        const weight = radius-Math.hypot(i-x,j-y);
        if (weight>0) list.push([i+nx*j,weight]);
      }
    return list;
  });
  const sum = a => a.reduce((s,v)=>s+v,0);
  const target = fraction*count, free = count-sum(solid)-sum(empty);
  const initial = (target-sum(solid))/free;
  if (fixed[load] || !(initial>0 && initial<=1)) throw Error("Check load and material budget.");
  let rho = vector(count).map((_,i)=>empty[i] ? 0 : solid[i] ? 1 : initial);
  let change = 1;
  for (let step=0;step<=40;step++) {
    const {benefit,compliance} = analyse(rho,fixed,load);
    const done = step===40 || change<.008;
    send({step, done, rho:Array.from(rho), compliance, change});
    if (done) return;
    // Cone sensitivity filter, then an optimality-criteria update with move limit.
    const gain = vector(count);
    for (let e=0;e<count;e++) {
      let total = 0, value = 0;
      for (const [k,w] of neighbours[e]) {
        value += w*rho[k]*benefit[k];
        total += w;
      }
      gain[e] = Math.sqrt(value/(Math.max(.001,rho[e])*total));
    }
    const next = vector(count);
    let lo = 0, hi = Math.max(...gain)*10;
    for (let j=0;j<48;j++) {
      const lambda = (lo+hi)/2;
      for (let e=0;e<count;e++) {
        const x = rho[e];
        next[e] = empty[e] ? 0 : solid[e] ? 1 :
          Math.min(1,x+.18,Math.max(.001,x-.18,x*gain[e]/lambda));
      }
      if (sum(next)>target) lo = lambda;
      else hi = lambda;
    }
    change = next.reduce((v,x,i)=>Math.max(v,Math.abs(x-rho[i])),0);
    rho = next;
  }
}

self.onmessage = ({data}) => {
  try { optimise(data, frame => self.postMessage(frame)); }
  catch (error) { self.postMessage({error:error.message}); }
};
