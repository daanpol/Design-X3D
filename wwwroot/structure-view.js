import {boundary,dirs,lookup} from "./volume.mjs";

const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 base;
layout(location=3) in float code;
layout(location=4) in float ao;
uniform mat3 R;
uniform vec3 scale;
out vec3 N;
out vec3 ink;
out float depthY;
flat out int tag;
void main(){
  vec3 p=R*position;
  gl_Position=vec4(p*scale,1.);
  N=R*normal;
  ink=base*ao;
  depthY=position.y;
  tag=int(code);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 N;
in vec3 ink;
in float depthY;
uniform float section;
flat in int tag;
uniform bool pick;
out vec4 color;
void main(){
  if(depthY<section)discard;
  if(pick){
    color=vec4(float(tag&255),float((tag>>8)&255),float(tag>>16),255.)/255.;
  }else{
    float l=dot(N,normalize(vec3(-.4,.74,.54)));
    float light=.61+.37*max(l,0.)+.13*N.y+.12*N.z;
    color=vec4(ink*light+.09*pow(max(0.,dot(N,normalize(vec3(.24,.67,.71)))),16.),1.);
  }
}`;
const ramp=[[.12,.22,.52],[.04,.61,.86],[.1,.84,.71],[1,.85,.23],[.97,.23,.08]];
function heat(t){
  const u=Math.max(0,Math.min(3.999,t*4)),i=Math.floor(u);
  return ramp[i].map((x,j)=>x+(ramp[i+1][j]-x)*(u-i));
}
export function structureView(canvas,mark){
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!gl)throw Error("3D inspection requires WebGL 2.");
  const pr=gl.createProgram();
  for(const [kind,text] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const sh=gl.createShader(kind);gl.shaderSource(sh,text);gl.compileShader(sh);
    if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(sh));
    gl.attachShader(pr,sh);
  }
  gl.linkProgram(pr);gl.useProgram(pr);gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.DITHER);
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  for(const [i,off] of [0,3,6,9,10].entries()){
    gl.vertexAttribPointer(i,i<3?3:1,gl.FLOAT,false,44,4*off);
    gl.enableVertexAttribArray(i);
  }
  const uni=k=>gl.getUniformLocation(pr,k);
  const indexBuffer=gl.createBuffer();
  let count=0,split=0,yaw=.46,tilt=.42,zoom=1,down,bounds,indexed=false,section=0;
  function paint(pick=false){
    if(!count)return;
    const px=Math.min(2,devicePixelRatio);
    const w=canvas.width=Math.round(canvas.clientWidth*px),h=canvas.height=Math.round(canvas.clientHeight*px);
    const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(tilt),b=Math.sin(tilt);
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(uni("R"),false,[c,s*b,-s*a,-s,c*b,-c*a,0,a,b]);
    const dx=Math.abs(c)*bounds[0]+Math.abs(s)*bounds[1];
    const dy=Math.abs(s*b)*bounds[0]+Math.abs(c*b)*bounds[1]+Math.abs(a)*bounds[2];
    const pane=split?w/2:w;
    const sc=zoom*Math.min(pane*1.74/dx,h*1.51/dy);
    gl.uniform3f(uni("scale"),sc/pane,sc/h,-.85);
    gl.uniform1i(uni("pick"),pick?1:0);
    gl.uniform1f(uni("section"),indexed?(section-.5)*bounds[1]-.00001:-1);
    if(indexed){
      gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
      return;
    }
    if(split){
      gl.viewport(0,0,pane,h);gl.drawArrays(gl.TRIANGLES,0,split);
      gl.viewport(pane,0,pane,h);
    }
    gl.drawArrays(gl.TRIANGLES,split,count-split);
  }
  function show(g,solid,zones,values,peak,optimised=false,original=null){
    indexed=false;
    const length=Math.max(...g.dims);
    let data=new Float32Array(66000),used=0;
    bounds=g.dims.map(v=>v/length);
    const append=(mask,field,design)=>boundary(g,mask,(i,f,q)=>{
      const normal=dirs[f],v=g.xyz[i];
      const color=field?heat(field[i]/(peak||1)):zones[i]&1?[.23,.49,.98]:zones[i]&2?[1,.36,.08]:
        zones[i]&4?[1,.77,.21]:design?[.14,.72,.68]:[.67,.76,.8];
      const ao=q.map(pt=>{
        const axes=[0,1,2].filter(j=>!normal[j]);
        const off=v.map((x,j)=>x+normal[j]);
        function blocked(bits){
          const p=off.slice();
          axes.forEach((j,k)=>{if(bits&(1<<k))p[j]+=pt[j]>v[j]?1:-1;});
          return mask[lookup(g,...p)]?1:0;
        }
        return 1-.115*(blocked(1)+blocked(2)+blocked(3));
      });
      for(const j of [0,1,2,0,2,3]){
        const pt=q[j].map((x,k)=>(x-g.dims[k]*.5)/length);
        if(used+11>data.length){
          const next=new Float32Array(data.length*2);next.set(data);data=next;
        }
        data.set(pt,used);data.set(normal,used+3);data.set(color,used+6);
        data[used+9]=1+6*i+f;data[used+10]=ao[j];used+=11;
      }
    });
    if(original)append(original.mask,original.field,false);
    split=used/11;
    append(solid,values,optimised);
    count=used/11;
    gl.bufferData(gl.ARRAY_BUFFER,data.subarray(0,used),gl.DYNAMIC_DRAW);
    paint();
  }
  function surface(g,mesh,lattice){
    const {positions:p,normals:n,indices}=mesh;
    const span=Math.max(...g.dims);
    bounds=g.dims.map(v=>v/span);
    const data=new Float32Array(p.length/3*11);
    for(let i=0,k=0;i<p.length;i+=3,k+=11){
      const length=Math.hypot(n[i],n[i+1],n[i+2])||1;
      for(let j=0;j<3;j++){
        data[k+j]=((p[i+j]-g.origin[j])/g.h-.5*g.dims[j])/span;
        data[k+3+j]=n[i+j]/length;
      }
      data[k+6]=lattice?.94:.19;data[k+7]=lattice?.63:.74;
      data[k+8]=lattice?.32:.73;data[k+10]=1;
    }
    indexed=true;count=indices.length;split=0;
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    paint();
  }
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId);
    down={x:e.clientX,y:e.clientY,yaw,tilt,moved:false};
  };
  canvas.onpointermove=e=>{
    if(!down)return;
    const x=e.clientX-down.x,y=e.clientY-down.y;
    if(Math.hypot(x,y)>4)down.moved=true;
    if(down.moved){
      yaw=down.yaw+x*.008;tilt=Math.min(1.57,Math.max(-1.57,down.tilt+y*.008));paint();
    }
  };
  canvas.onpointerup=e=>{
    if(down&&!down.moved&&count){
      const p=new Uint8Array(4),r=canvas.getBoundingClientRect();
      paint(true);
      gl.readPixels(Math.floor((e.clientX-r.left)*canvas.width/r.width),
        canvas.height-1-Math.floor((e.clientY-r.top)*canvas.height/r.height),1,1,gl.RGBA,gl.UNSIGNED_BYTE,p);
      paint();
      const code=p[0]+256*p[1]+65536*p[2]-1;
      if(code>=0&&p[3]===255)mark(Math.floor(code/6),code%6);
    }
    down=null;
  };
  canvas.onlostpointercapture=()=>down=null;
  canvas.onwheel=e=>{e.preventDefault();zoom=Math.min(6,Math.max(.4,zoom*Math.exp(-e.deltaY*.001)));paint();};
  function reset(){yaw=.46;tilt=.42;zoom=1;paint();}
  canvas.ondblclick=reset;
  new ResizeObserver(()=>paint()).observe(canvas);
  return {show,reset,surface,cut(t){section=t;paint();}};
}
