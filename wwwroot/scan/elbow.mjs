// The same section law as the FreeCAD loft. X and Y point along the two legs.
export function elbowPreview(g,fields,patches) {
  const B = fields[g.r], bias = fields[g.bias];
  const r = fields[patches[g.run].d]/2, s = fields[patches[g.branch].d]/2;
  const min = Math.min(r,s), max = Math.max(r,s), half = g.half*Math.PI/180;
  if (B<=max || B>10*min || max>2*min || Math.abs(bias)>.25*min) return null;
  const radius = t => r+(s-r)*t*t*(3-2*t)+bias*16*(t*(1-t))**2;
  return {
    at(u,v) {
      const t = u*Math.PI/2, phi = half*(2*v-1);
      const R = radius(u), D = B-R+R*Math.cos(phi);
      return [B-s-D*Math.sin(t), B-r-D*Math.cos(t), R*Math.sin(phi)];
    },
    error([x,y,z]) {
      const i = B-s-x, j = B-r-y;
      const t = Math.min(Math.PI/2,Math.max(0,Math.atan2(i,j)));
      const R = radius(t*2/Math.PI);
      const rho = i*Math.sin(t)+j*Math.cos(t)-B+R;
      const phi = Math.min(half,Math.max(-half,Math.atan2(z,rho)));
      return Math.hypot(i*Math.cos(t)-j*Math.sin(t),rho-R*Math.cos(phi),z-R*Math.sin(phi));
    },
  };
}

export function elbowView(g) {
  const [x,y,z] = g.axes;
  const up = z[2]<0 ? -.66 : .66;
  const v = x.map((a,i)=>-a-.8*y[i]+up*z[i]);
  return v.map(d=>d/Math.hypot(...v));
}

export function supportError(a,b) {
  if (!a || a.form!=='surface' || b.form!=='surface') return 'Pick a cylindrical patch on a straight leg.';
  if (a===b) return 'Pick a different cylinder for the other end.';
  const dot = a.axes[2].reduce((sum,v,i)=>sum+v*b.axes[2][i],0);
  if (Math.abs(dot)>Math.sin(5*Math.PI/180)) return 'The legs must meet within 5° of a right angle.';
  return '';
}

// Suggest a second end from the measured axes. Only the server can accept
// a pair, after checking normals and the intervening scan triangles.
export function partner(first,patches,bends,tolerance) {
  const known = bends.find(g=>[g.run+1,g.branch+1].includes(first.label));
  if (known) return patches[known.run+1===first.label ? known.branch : known.run];
  const d = first.axes[2], a = first.diameter/2;
  const dot = (v,w)=>v.reduce((sum,c,i)=>sum+c*w[i],0);
  let candidate, lowest = Infinity;
  for (const other of patches) {
    if (supportError(first,other)) continue;
    const e = other.axes[2], b = other.diameter/2, scale = Math.min(a,b);
    if (scale<.55*Math.max(a,b)) continue;
    const delta = other.origin.map((v,i)=>v-first.origin[i]);
    const cosine = dot(d,e);
    const t = (dot(delta,d)-cosine*dot(delta,e))/(1-cosine*cosine);
    const u = t*cosine-dot(delta,e);
    const gap = Math.hypot(...delta.map((v,i)=>v-t*d[i]+u*e[i]));
    if (gap>Math.max(tolerance*3,.05*scale)) continue;
    const near = (h,v)=>Math.abs(v-h/2)-h/2;
    const m = near(first.height,t), n = near(other.height,u);
    if (m<-.15*a || n<-.15*b || m>5*a || n>5*b ||
        first.height<.38*a || other.height<.38*b || Math.abs(m+b-n-a)>1.48*scale) continue;
    const score = (gap+Math.abs(m+b-n-a))/scale+Math.abs(cosine)+(other.grade==='weak' ? 1 : 0);
    if (score<lowest) { lowest=score; candidate=other; }
  }
  return candidate;
}
