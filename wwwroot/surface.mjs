// Clamped bicubic B-splines on a rectangular control lattice. Row-major XYZ, mm.
export const sub = (a,b) => a.map((v,i)=>v-b[i]);
export const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
export const cross = (a,b) => [a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
export const unit = a => a.map(x=>x/(Math.hypot(...a)||1));
const seq = (n,fn) => Array.from({length:n},(_,i)=>fn(i));
const knots = n => seq(n+4,i=>Math.max(0,Math.min(1,(i-3)/(n-3))));

export function example(kind="fairing") {
  if(kind==="foil"){
    const cols=81,rows=33;
    return {name:"Tapered wing",cols,rows,points:seq(cols*rows,i=>{
      const s=2*(i%cols)/(cols-1)-1, t=Math.floor(i/cols)/(rows-1);
      const chord=185-80*s*s;
      return [480*s,-90+135*s*s+chord*t,4*t*(1-t)*chord*(.009+.037*s*s)];
    })};
  }
  const cols=61, rows=37;
  const points=seq(cols*rows,i=>{
    const u=(i%cols)/(cols-1), v=2*Math.floor(i/cols)/(rows-1)-1;
    const wave=Math.sin(Math.PI*u);
    if(kind==="saddle") return [156*(u-.5),54*v,26*(2*u-1)*v+12*wave*(1-v*v)];
    if(kind==="wing") return [200*(u-.5), (46-21*u)*v+32*u, 24*u*u+(1-.45*u)*15*(1-v*v)+10*v*(u-.5)];
    const crown=44*Math.exp(-((u-.39)**2)/.085)*(1-.9*v*v);
    return [185*(u-.5)+9*v*v*(.5-u), v*(40+15*wave-9*u),
      crown+8*wave-7*u+6*v*wave+4*v*v*Math.cos(2*Math.PI*u)];
  });
  return {cols,rows,points,name:({fairing:"Canopy",wing:"Swept panel",saddle:"Twisted panel"})[kind]};
}

// Nonzero cubic basis weights via the Cox–de Boor recursion.
function weights(n,count,coordinates) {
  const t=knots(n);
  return seq(count,index=>{
    const x=coordinates?coordinates[index]:index/(count-1);
    let span=3;
    while(span<n-1 && t[span+1]<=x) span++;
    const b=[1,0,0,0];
    for(let d=1;d<=3;d++) {
      let carry=0;
      for(let j=0;j<d;j++) {
        const a=t[span+1+j-d], end=t[span+1+j], ratio=b[j]/(end-a);
        b[j]=carry+(end-x)*ratio;
        carry=(x-a)*ratio;
      }
      b[d]=carry;
    }
    return {start:span-3,b};
  });
}

function samples(cage,cols,rows,visit,us,vs) {
  const u=weights(cage.cols,cols,us),v=weights(cage.rows,rows,vs);
  const keys=new Int32Array(16), w=new Float64Array(16);
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){
    let k=0;
    for(let j=0;j<4;j++) for(let i=0;i<4;i++){
      keys[k]=(v[y].start+j)*cage.cols+u[x].start+i;
      w[k++]=u[x].b[i]*v[y].b[j];
    }
    visit(y*cols+x,keys,w);
  }
}

export function evaluate(cage,cols,rows,us,vs) {
  const points=[];
  samples(cage,cols,rows,(index,key,w)=>{
    let x=0,y=0,z=0;
    for(let i=0;i<16;i++){
      const p=cage.points[key[i]];
      x+=p[0]*w[i]; y+=p[1]*w[i]; z+=p[2]*w[i];
    }
    points.push([x,y,z]);
  },us,vs);
  return {cols,rows,points};
}

export function errors(cage) {
  const src=cage.source, fit=evaluate(cage,src.cols,src.rows);
  const deltas=fit.points.map((p,i)=>Math.hypot(...sub(p,src.points[i])));
  return {deltas,max:Math.max(...deltas),rms:Math.sqrt(deltas.reduce((sum,d)=>sum+d*d,0)/deltas.length)};
}

// Construct the least-squares normal equations for three coordinates together.
// Eliminate pinned coefficients exactly, then solve the symmetric system via Cholesky.
export function refit(cage) {
  const {cols,rows,source,pins,points}=cage, n=cols*rows;
  const a=seq(n,()=>new Float64Array(n)), rhs=seq(n,()=>[0,0,0]);
  samples(cage,source.cols,source.rows,(index,key,w)=>{
    for(let i=0;i<16;i++) {
      const row=a[key[i]], r=rhs[key[i]];
      for(let j=0;j<16;j++) row[key[j]]+=w[i]*w[j];
      for(let k=0;k<3;k++) r[k]+=w[i]*source.points[index][k];
    }
  });
  const penalty=source.points.length/n * .25*(cage.fairness/100)**2;
  for(let j=0;j<n;j++){
    for(const step of [1,cols]){
      if(step===1 ? j%cols>=cols-2 : j+2*cols>=n) continue;
      const d=[1,-2,1];
      for(let x=0;x<3;x++)for(let y=0;y<3;y++)a[j+x*step][j+y*step]+=penalty*d[x]*d[y];
    }
  }
  for(const p of pins) {
    for(let i=0;i<n;i++) {
      for(let k=0;k<3;k++) rhs[i][k]-=a[i][p]*points[p][k];
      a[i][p]=a[p][i]=0;
    }
    a[p][p]=1; rhs[p]=points[p].slice();
  }
  for(let i=0;i<n;i++) {
    for(let j=0;j<=i;j++) {
      let sum=a[i][j];
      for(let k=0;k<j;k++)sum-=a[i][k]*a[j][k];
      if(i===j && !(sum>1e-12)) throw Error("Too few independent samples. Increase smoothing or use a coarser cage.");
      a[i][j]=i===j ? Math.sqrt(sum) : sum/a[j][j];
    }
    for(let k=0;k<3;k++) {
      for(let j=0;j<i;j++)rhs[i][k]-=a[i][j]*rhs[j][k];
      rhs[i][k]/=a[i][i];
    }
  }
  for(let i=n-1;i>=0;i--)for(let k=0;k<3;k++){
    for(let j=i+1;j<n;j++)rhs[i][k]-=a[j][i]*rhs[j][k];
    rhs[i][k]/=a[i][i];
  }
  // An OBJ with identical X stations along its chord should retain them.
  // Independent smoothing can otherwise introduce unintended sweep in X.
  if(source.points.every((p,i)=>Math.abs(p[0]-source.points[i%source.cols][0])<1e-8)){
    const pinned=new Set(pins);
    for(let i=0;i<cols;i++){
      const keys=seq(rows,j=>j*cols+i);
      const fixed=keys.filter(k=>pinned.has(k));
      const x=fixed.length?points[fixed[0]][0]:keys.reduce((s,k)=>s+rhs[k][0],0)/rows;
      if(fixed.every(k=>Math.abs(points[k][0]-x)<1e-8))
        for(const k of keys)if(!pinned.has(k))rhs[k][0]=x;
    }
  }
  return {...cage,points:rhs};
}

export function fit(source) {
  const {points:p,cols:w,rows:h}=source;
  const direction=unit(cross(sub(p[w-1],p[0]),sub(p[(h-1)*w],p[0])));
  if(Math.hypot(...direction)<.99) throw Error("The corner edges must span a plane.");
  return refit({schema:"dx-panel-1",source,cols:Math.min(w,7),rows:Math.min(h,5),points:[],
    pins:[],direction,depth:3,fairness:3});
}

export function searchExample(){
  return {...fit(example()),depth:12,pins:[17]};
}

export function flightWing(){
  const doc=fit(example("foil"));
  const wing=refit({...doc,fairness:0,cols:9,rows:7});
  // The centre mounting point is a fixed design constraint in this example.
  return {...wing,pins:[31]};
}

// Boehm knot insertion at every span midpoint. New coefficients with any
// contribution from a protected point inherit its pin.
function split(line) {
  const initial=line.length, t=knots(initial);
  for(let j=0;j<initial-3;j++){
    const x=(j+.5)/(initial-3), k=t.findIndex(v=>v>x)-1;
    const next=line.slice(0,k-2);
    for(let i=k-2;i<=k;i++){
      const f=(x-t[i])/(t[i+3]-t[i]);
      const a=line[i-1],b=line[i];
      next.push({p:a.p.map((v,d)=>v*(1-f)+b.p[d]*f),pinned:a.pinned||b.pinned});
    }
    line=next.concat(line.slice(k));
    t.splice(k+1,0,x);
  }
  return line;
}

export function subdivide(cage) {
  const cols=cage.cols*2-3,rows=cage.rows*2-3;
  if(Math.max(cols,rows)>19) throw Error("This cage is at the 19-control limit per direction.");
  const locked=new Set(cage.pins);
  const horiz=seq(cage.rows,j=>split(seq(cage.cols,i=>{
    const key=j*cage.cols+i;
    return {p:cage.points[key],pinned:locked.has(key)};
  })));
  const vertical=seq(cols,i=>split(horiz.map(row=>row[i])));
  const points=[],pins=[];
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
    const {p,pinned}=vertical[i][j];
    if(pinned)pins.push(points.length);
    points.push(p);
  }
  return {...cage,cols,rows,points,pins};
}

export function toObj(grid) {
  const lines=["# Design X3D | mm | quad grid"];
  for(const p of grid.points)lines.push("v "+p.join(" "));
  for(let j=0;j<grid.rows-1;j++)for(let i=0;i<grid.cols-1;i++){
    const k=j*grid.cols+i+1;
    lines.push("f "+[k,k+1,k+1+grid.cols,k+grid.cols].join(" "));
  }
  return lines.join("\n")+"\n";
}

export function checkGrid(grid,max=161) {
  const {cols,rows,points}=grid;
  if(![cols,rows].every(n=>Number.isInteger(n)&&n>=4&&n<=max) ||
     !Array.isArray(points)||points.length!==cols*rows ||
     !points.every(p=>Array.isArray(p)&&p.length===3&&p.every(x=>Number.isFinite(x)&&Math.abs(x)<=100000)))
    throw Error("Expected a complete rectangular XYZ grid, 4–"+max+" points per direction.");
  return grid;
}

// Recover the tensor order from topology rather than relying on OBJ vertex numbering.
export function parseObj(text,name) {
  const points=[],faces=[];
  for(const raw of text.split(/\r?\n/)){
    const [tag,...values]=raw.split("#")[0].trim().split(/\s+/);
    if(tag==="v")points.push(values.slice(0,3).map(Number));
    if(tag==="f")faces.push(values.map(v=>{
      const i=Number(v.split("/")[0]); return i<0?points.length+i:i-1;
    }));
    if(points.length>161**2 || faces.length>160**2)throw Error("Reduce the OBJ grid to at most 161 × 161 vertices.");
  }
  const fail=()=>{throw Error("Use one rectangular quad patch without holes, triangles or welded seams.");};
  const edges=points.map(()=>new Set());
  for(const f of faces){
    if(f.length!==4 || new Set(f).size!==4 || f.some(i=>!Number.isInteger(i)||!edges[i]))fail();
    f.forEach((v,j)=>{edges[v].add(f[(j+1)%4]);edges[v].add(f[(j+3)%4]);});
  }
  const corners=edges.map((e,i)=>e.size===2?i:-1).filter(i=>i>=0);
  if(corners.length!==4||edges.some(e=>e.size<2||e.size>4))fail();
  function distance(start) {
    const d=points.map(()=>-1), queue=[start];d[start]=0;
    for(const p of queue)for(const nb of edges[p])if(d[nb]<0){d[nb]=d[p]+1;queue.push(nb);}
    return d;
  }
  const origin=corners[0], f=faces.find(face=>face.includes(origin));
  const across=f[(f.indexOf(origin)+1)%4];
  const d=distance(origin), fromNext=distance(across);
  if(d.includes(-1))fail();
  const end=corners.filter(i=>fromNext[i]<d[i]).sort((a,b)=>d[a]-d[b])[0];
  if(end===undefined)fail();
  const dx=distance(end), cols=d[end]+1,rows=points.length/cols;
  if(!Number.isInteger(rows)||faces.length!==(cols-1)*(rows-1))fail();
  const grid=[],used=new Set();
  const key=d.map((r,i)=>{
    const x=(r+cols-1-dx[i])/2,y=r-x,k=y*cols+x;
    if(!Number.isInteger(x)||x<0||x>=cols||y<0||y>=rows||grid[k])fail();
    grid[k]=points[i];
    return k;
  });
  for(const face of faces){
    const ids=face.map(i=>key[i]), k=Math.min(...ids);
    if(used.has(k)||k%cols===cols-1||![k+1,k+cols,k+cols+1].every(v=>ids.includes(v)))fail();
    if(ids.some((v,i)=>![1,cols].includes(Math.abs(v-ids[(i+1)%4]))))fail();
    used.add(k);
  }
  return checkGrid({name,cols,rows,points:grid});
}
