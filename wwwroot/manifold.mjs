// Exact indexed topology, without tolerance welding. Matching oriented
// half-edges alone can miss two otherwise closed surfaces pinched together
// at a vertex. Verify one cycle of incident faces at every vertex too.
export function closedShell(n,ids,size=3){
  if(!n||!ids.length||ids.length%size)throw Error("Incomplete mesh.");
  const head=new Int32Array(n).fill(-1),next=new Int32Array(ids.length);
  const twin=new Int32Array(ids.length).fill(-1);
  const forward=i=>(i+1)%size?i+1:i+1-size;
  for(let i=0;i<ids.length;i++){
    const a=ids[i];
    if(!Number.isInteger(a)||a<0||a>=n||a===ids[forward(i)])throw Error("Invalid face corner.");
    next[i]=head[a];head[a]=i;
  }
  let visits=0;
  for(let i=0;i<ids.length;i++){
    const a=ids[i],b=ids[forward(i)];
    for(let j=head[b];j>=0;j=next[j]){
      if(++visits>ids.length*96)throw Error("Excessive mesh vertex valence.");
      if(ids[forward(j)]!==a)continue;
      if(twin[i]>=0)throw Error("Non-manifold edge. Rebuild the surface.");
      twin[i]=j;
    }
    if(twin[i]<0)throw Error("Open mesh or inconsistent winding. Rebuild the surface.");
  }
  for(const first of head){
    if(first<0)throw Error("Isolated mesh vertex.");
    let count=0;
    for(let j=first;j>=0;j=next[j])count++;
    let j=first;
    do{
      if(--count<0)throw Error("Invalid mesh vertex fan.");
      j=forward(twin[j]);
    }while(j!==first);
    if(count)throw Error("Pinched mesh vertex. Rebuild the surface.");
  }
  // With a single fan at every vertex, vertex connectivity is sufficient.
  const queue=new Int32Array(n),seen=new Uint8Array(n);
  seen[0]=1;
  let length=1;
  for(let k=0;k<length;k++){
    for(let i=head[queue[k]];i>=0;i=next[i]){
      const b=ids[forward(i)];
      if(!seen[b]){seen[b]=1;queue[length++]=b;}
    }
  }
  if(length!==n)throw Error("Disconnected shells. Verify a single solid.");
  return {vertices:n,edges:ids.length/2,faces:ids.length/size,boundaryEdges:0,nonManifoldVertices:0,shells:1};
}
export function checkCage(cage){
  return closedShell(cage.points.length,cage.faces.flat(),4);
}
