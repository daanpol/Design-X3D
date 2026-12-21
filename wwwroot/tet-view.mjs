export function normalField(p,t){
  const normals=new Float32Array(p.length);
  for(let i=0;i<t.length;i+=3){
    const a=3*t[i],b=3*t[i+1],c=3*t[i+2];
    for(let k=0;k<3;k++){
      const u=(k+1)%3,v=(k+2)%3;
      const n=(p[b+u]-p[a+u])*(p[c+v]-p[a+v])-(p[b+v]-p[a+v])*(p[c+u]-p[a+u]);
      normals[a+k]+=n;normals[b+k]+=n;normals[c+k]+=n;
    }
  }
  return normals;
}
