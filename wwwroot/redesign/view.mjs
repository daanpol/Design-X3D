import * as T from '../vendor/three/three.module.min.js';
import {OrbitControls} from '../vendor/three/OrbitControls.js';
import {localMesh} from './screen.mjs';

export function viewport(canvas){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true,stencil:true});
  renderer.setPixelRatio(Math.min(2,devicePixelRatio));
  renderer.localClippingEnabled=true;
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,5000);
  camera.up.set(0,0,1);
  const orbit=new OrbitControls(camera,canvas);
  const layer=new T.Group();
  scene.add(layer,new T.HemisphereLight(0xdbf8ff,0xaec4d9,1.42));
  for(const [x,y,z,strength] of [[4,-6,9,2.2],[-2,4,3,1.24],[4,2,-1,.5]]){
    const l=new T.DirectionalLight(0xffffff,strength);
    l.position.set(x,y,z);
    scene.add(l);
  }
  let model,box,planes=[],locks=true,slice=false;
  const draw=()=>renderer.render(scene,camera);
  function resize(){
    const a=canvas.clientWidth/canvas.clientHeight;
    if(!box||!(a>0))return;
    const [L,W,H]=box.size;
    const width=Math.max(L*1.22,W*1.35,(L*.32+W*.74+H*.95)*a);
    Object.assign(camera,{left:-width/2,right:width/2,top:width/a/2,bottom:-width/a/2});
    camera.updateProjectionMatrix();
    renderer.setSize(canvas.clientWidth,canvas.clientHeight,false);
    draw();
  }
  function fit(){
    camera.zoom=1;
    camera.position.set(260,-640,420);
    orbit.target.set(0,0,0);
    orbit.update();
    resize();
  }
  function show(bytes,stock,spec,others=[]){
    const first=!box;
    box=stock;
    model={bytes,stock,spec,others};
    for(const obj of [...layer.children]){
      layer.remove(obj);
      obj.geometry.dispose();
      obj.material.dispose();
    }
    const {positions,indices}=localMesh(bytes,stock);
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(positions,3));
    geo.setIndex(new T.BufferAttribute(indices,1));
    planes=slice?[new T.Plane(new T.Vector3(0,0,-1),0)]:[];
    const mesh=new T.Mesh(geo,new T.MeshStandardMaterial({color:0x78b5c5,roughness:.49,
      metalness:.24,side:T.DoubleSide,flatShading:true,clippingPlanes:planes,
      polygonOffset:true,polygonOffsetFactor:1,polygonOffsetUnits:1}));
    // Parity of clipped triangles identifies material under the section plane.
    // Keep voids and passages clear. This cap is display geometry only.
    if(slice){
      const mask=new T.Mesh(geo,new T.MeshBasicMaterial({side:T.DoubleSide,colorWrite:false,depthWrite:false,
        depthTest:false,clippingPlanes:planes,stencilWrite:true,stencilFunc:T.AlwaysStencilFunc,
        stencilZPass:T.InvertStencilOp}));
      mask.renderOrder=-2;
      layer.add(mask);
      const cap=new T.Mesh(new T.PlaneGeometry(...stock.size.slice(0,2)),
        new T.MeshBasicMaterial({color:0xb6e5ec,side:T.DoubleSide,stencilWrite:true,
          stencilFunc:T.NotEqualStencilFunc,stencilRef:0,stencilZPass:T.ZeroStencilOp}));
      cap.renderOrder=-1;
      layer.add(cap);
    }
    layer.add(mesh);
    layer.add(new T.LineSegments(new T.EdgesGeometry(geo,18),new T.LineBasicMaterial({
      color:0x113442,transparent:true,opacity:.78,clippingPlanes:planes})));
    const [L,W,H]=stock.size;
    if(locks){
      function mark(geometry,x,y,v,z=0){
        const color=v?0xf9a75b:0x30ddbc;
        const obj=new T.Mesh(geometry,new T.MeshBasicMaterial({color,transparent:true,opacity:.56,
          depthWrite:false,clippingPlanes:planes,side:T.DoubleSide}));
        obj.position.set(x,y,z);
        layer.add(obj);
        const line=new T.LineSegments(new T.EdgesGeometry(geometry,20),
          new T.LineBasicMaterial({color,clippingPlanes:planes}));
        line.position.copy(obj.position);
        layer.add(line);
      }
      if(!stock.holes.length){
        for(const sign of [-1,1]){
          const d=Math.min(spec.lock,L/2);
          const f=stock.axes[0][spec.role>>1]*(spec.role%2?1:-1);
          mark(new T.BoxGeometry(d+.045,W+.045,H+.045),sign*(L-d)/2,0,sign*f<0);
        }
      }else for(const [i,{xy,radius:r}] of stock.holes.entries()){
        const shape=new T.Shape();
        shape.absarc(0,0,r+spec.lock,0,Math.PI*2,false);
        const inner=new T.Path();
        inner.absarc(0,0,r-.02,0,Math.PI*2,true);
        shape.holes.push(inner);
        mark(new T.ExtrudeGeometry(shape,{bevelEnabled:false,curveSegments:60,depth:H+.05}),
          ...xy,i===spec.role,-H/2-.025);
      }
    }
    for(const bytes of others){
      const other=localMesh(bytes,stock);
      const shell=new T.BufferGeometry();
      shell.setAttribute('position',new T.BufferAttribute(other.positions,3));
      shell.setIndex(new T.BufferAttribute(other.indices,1));
      // Keep cap and shank normals separate at the sharp rim.
      const bolt=new T.Mesh(shell,new T.MeshStandardMaterial({color:0x9caab5,flatShading:true,metalness:.34,
        roughness:.36,side:T.DoubleSide,clippingPlanes:planes}));
      layer.add(bolt);
      layer.add(new T.LineSegments(new T.EdgesGeometry(shell,22),new T.LineBasicMaterial({
        color:0x273b4d,transparent:true,opacity:.85,clippingPlanes:planes})));
    }
    if(first)fit();else resize();
  }
  const refresh=()=>{if(model)show(model.bytes,model.stock,model.spec,model.others);};
  new ResizeObserver(resize).observe(canvas);
  orbit.addEventListener('change',draw);
  return {show,fit,cut(v){slice=v;refresh();},locks(v){locks=v;refresh();}};
}
