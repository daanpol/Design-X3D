import * as T from '../vendor/three/three.module.min.js';

// One owner per triangle of the cleaned mesh. Indices stay in STL order for picking.
export function patchMesh(group, geometry, review, wire) {
  const geo = geometry.toNonIndexed();
  geometry.dispose();
  const colors = new T.BufferAttribute(new Float32Array(geo.attributes.position.count * 3),3);
  geo.setAttribute('color',colors);
  const surface = new T.Mesh(geo,new T.MeshStandardMaterial({
    side:T.DoubleSide, vertexColors:true, roughness:.64, metalness:.1, wireframe:wire,
  }));
  const lines = new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({
    color:0xfff0a3,transparent:true,opacity:.84,depthTest:false,depthWrite:false,
  }));
  lines.renderOrder = 2;
  group.add(surface,lines);
  const { labels, patches, pick } = review;
  const neutral = new T.Color('#516175');
  const tones = {high:'#20c3b0',check:'#f6ac42',weak:'#ed6472'};
  let mapped = null, last = '';
  function update(active, isolated, guide, omitted, filter, links=[], prior=false) {
    const key = [active,isolated,omitted.join(','),filter,links.join(','),prior].join('/');
    if (key !== last) {
      last = key;
      const palette = [neutral.clone().multiplyScalar(active ? .43 : 1)];
      for (const p of patches) {
        const c = new T.Color(tones[p.grade]);
        if (p.label === active) c.set('#ffe08a');
        else if (links.includes(p.label)) c.set('#55c9c4');
        else if (active || (filter && filter !== p.grade)) c.lerp(neutral,.84).multiplyScalar(.65);
        else if (omitted.includes(p.label)) c.multiplyScalar(.72);
        palette.push(c);
      }
      const indices = [];
      mapped = active && isolated ? [] : null;
      for (let i=0; i<labels.length; i++) {
        const color = palette[labels[i]];
        for (let k=0;k<3;k++) color.toArray(colors.array,i*9+3*k);
        if (mapped && labels[i]===active) {
          mapped.push(i);
          indices.push(3*i,3*i+1,3*i+2);
        }
      }
      geo.setIndex(mapped ? indices : null);
      colors.needsUpdate = true;
    }
    lines.visible = guide.length>0;
    lines.geometry.dispose();
    lines.geometry = new T.BufferGeometry();
    lines.geometry.setAttribute('position',new T.Float32BufferAttribute(guide,3));
  }
  return {
    surface, update,
    select(face) { pick(face == null ? 0 : labels[mapped ? mapped[face] : face]); },
  };
}
