// Units stay in the report. Only relative distances to the measured ideal enter the slider score.
export const metrics=[
  {key:"drag",label:"Drag",title:"Lower drag",unit:"N",digits:4,sign:1},
  {key:"mass",label:"Mass",title:"Lower mass",unit:"g",digits:1,sign:1},
  {key:"deflection",label:"Displacement",title:"Higher stiffness",unit:"mm",digits:5,sign:1},
  {key:"wall",label:"Projected wall",title:"Thicker minimum wall",unit:"mm",digits:2,sign:-1}
];

export function dominates(a,b,axes=metrics){
  return axes.every(m=>m.sign*(a[m.key]-b[m.key])<=0)&&
    axes.some(m=>m.sign*(a[m.key]-b[m.key])<0);
}

export function frontier(rows,axes=metrics){
  return rows.filter(r=>!rows.some(other=>dominates(other,r,axes)));
}

export function compatible(r,locks){
  return r.compatible&&Object.entries(locks).every(([i,v])=>r.shift[i]===v);
}

export function compare(rows,weights,locks={}){
  const valid=rows.filter(r=>!r.failed.length&&compatible(r,locks));
  const front=frontier(valid);
  const ranges=metrics.map(m=>{
    const values=front.map(row=>m.sign*row[m.key]);
    const low=Math.min(...values);
    return {low,width:values.length?Math.max(...values)-low:0};
  });
  const sum=weights.reduce((a,b)=>a+b,0);
  const scores=new Map();
  for(const row of front){
    const costs=metrics.map(({key,sign},i)=>{
      const {low,width}=ranges[i];
      return width>1e-12?(row[key]*sign-low)/width*weights[i]/(sum||1):0;
    });
    scores.set(row,Math.max(...costs)+.05*costs.reduce((a,b)=>a+b,0));
  }
  const sorted=front.slice().sort((a,b)=>scores.get(a)-scores.get(b));
  const meaningful=sum>0&&ranges.some((r,i)=>r.width>1e-12&&weights[i]);
  return {valid,front,ranges,best:meaningful||front.length===1?sorted[0]:null};
}
