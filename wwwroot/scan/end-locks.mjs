// Dimensioned pads on a solid rectangular stock. Frame axes are in scanner coordinates.
export function endLocks(stock,depth){
  const length=Math.max(...stock.size),k=stock.size.indexOf(length);
  if(stock.holes.length || !Number.isFinite(depth) || depth<=0 || depth>length/2)
    throw Error('End pads require a solid blank and a positive depth up to half its length.');
  const axis=stock.axes[k];
  return [-1,1].map(sign=>({
    type:'plane',manual:true,on:true,padDepth:depth,pairFraction:2*depth/length,
    name:'End pad · '+depth+' mm',axis:axis.map(v=>-sign*v),
    center:stock.center.map((v,i)=>v+sign*axis[i]*length/2),
  }));
}
