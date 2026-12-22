import {boundary,dirs,lookup} from "./volume.mjs";
import {heat} from "./surface-field.mjs";

const vertex=`#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 base;
layout(location=3) in float code;
layout(location=4) in float ao;
uniform mat3 R;
uniform vec3 scale;
uniform bool cap;
uniform float section;
out vec3 N;
out vec3 ink;
out float depthY;
out vec3 localPoint;
out vec2 quadCoord;
uniform bool wire;
flat out int tag;
void main(){
  vec3 p=R*position;
  gl_Position=vec4(p*scale,1.);
  N=R*normal;
  quadCoord=vec2(code,ao);
  ink=base*(wire?1.:ao);
  depthY=position.y;
  localPoint=position;
  tag=int(code);
  if(cap){
    vec2 quad[4]=vec2[](vec2(-1.,-1.),vec2(1.,-1.),vec2(-1.,1.),vec2(1.,1.));
    vec2 q=quad[gl_VertexID];
    gl_Position=vec4((R*vec3(q.x,section,q.y))*scale,1.);
    depthY=section;
    ink=vec3(1.,.51,.19);
    N=vec3(0.,1.,0.);
    tag=0;
  }
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec3 N;
in vec3 ink;
in float depthY;
in vec3 localPoint;
in vec2 quadCoord;
uniform bool wire;
uniform bool triangleWire;
uniform int nDots;
uniform vec4 dots[96];
uniform vec3 tint[96];
uniform bool positionPick;
uniform vec4 probe;
uniform bool slicing;
uniform float section;
flat in int tag;
uniform bool pick;
uniform bool zebra;
uniform bool cap;
out vec4 color;
void main(){
  if(slicing&&depthY<section)discard;
  if(pick){
    int id=positionPick?int(gl_FragCoord.z*16777215.+.5):tag;
    color=vec4(float(id&255),float((id>>8)&255),float(id>>16),255.)/255.;
  }else if(zebra&&!cap){
    vec3 ray=reflect(vec3(0.,0.,-1.),normalize(N));
    float phase=dot(ray,normalize(vec3(.48,1.,.12)))*25.;
    float width=clamp(fwidth(phase)*.7,.04,1.);
    float band=mix(smoothstep(-width,width,sin(phase)),.5,smoothstep(1.7,4.,fwidth(phase)));
    color=vec4(mix(vec3(.065,.13,.16),vec3(.92,.99,.96),band),1.);
  }else{
    float l=dot(N,normalize(vec3(-.4,.74,.54)));
    float light=.61+.37*max(l,0.)+.13*N.y+.12*N.z;
    color=vec4(ink*light+.09*pow(max(0.,dot(N,normalize(vec3(.24,.67,.71)))),16.),1.);
    if(wire){
      vec2 d=min(quadCoord,1.-quadCoord)/max(fwidth(quadCoord),vec2(.0001));
      float edge=min(d.x,d.y);
      if(triangleWire){
        float w=1.-quadCoord.x-quadCoord.y;
        edge=min(edge,w/max(fwidth(w),.0001));
      }
      color.rgb=mix(vec3(.02,.16,.18),color.rgb,.22+.78*smoothstep(.04,.94,edge));
    }
    for(int i=nDots-1;i>=0;i--){
      float r=distance(localPoint,dots[i].xyz)/dots[i].w;
      if(r>1.)continue;
      color.rgb=mix(color.rgb,tint[i]*(.73+.29*light),.86);
      break;
    }
    if(probe.w>0.){
      float d=distance(localPoint,probe.xyz)-probe.w;
      float w=max(.00001,fwidth(d));
      if(d<0.)color.rgb=mix(color.rgb,ink,.5);
      color.rgb=mix(color.rgb,vec3(.04,.1,.14),1.-smoothstep(1.6*w,2.4*w,abs(d)));
      color.rgb=mix(color.rgb,vec3(1.),1.-smoothstep(.55*w,1.3*w,abs(d)));
    }
  }
}`;
export function structureView(canvas,mark,overlay,linked){
  const gl=canvas.getContext("webgl2",{alpha:true,antialias:true,stencil:true});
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
  // The display resolves antialiased edge pixels by averaging samples.
  // Face IDs must come from a single sample, even at a shared edge.
  const picking=gl.createFramebuffer(),pickColor=gl.createRenderbuffer(),pickDepth=gl.createRenderbuffer();
  let pickWidth=0,pickHeight=0;
  function pickTarget(w,h){
    gl.bindFramebuffer(gl.FRAMEBUFFER,picking);
    if(w===pickWidth&&h===pickHeight)return;
    for(const [buffer,format,slot] of [[pickColor,gl.RGBA8,gl.COLOR_ATTACHMENT0],
                                       [pickDepth,gl.DEPTH_COMPONENT24,gl.DEPTH_ATTACHMENT]]){
      gl.bindRenderbuffer(gl.RENDERBUFFER,buffer);
      gl.renderbufferStorage(gl.RENDERBUFFER,format,w,h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER,slot,gl.RENDERBUFFER,buffer);
    }
    gl.bindRenderbuffer(gl.RENDERBUFFER,null);
    pickWidth=w;pickHeight=h;
  }
  let count=0,split=0,yaw=.46,tilt=.42,zoom=1,down,bounds,indexed=false,section=0;
  let brush=null,frame,scene,wire=false;
  function paint(pick=false){
    if(!count)return;
    const px=Math.min(2,devicePixelRatio);
    const w=Math.round(canvas.clientWidth*px),h=Math.round(canvas.clientHeight*px);
    if(!w||!h)return;
    if(canvas.width!==w)canvas.width=w;
    if(canvas.height!==h)canvas.height=h;
    if(pick)pickTarget(w,h);
    else gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    const c=Math.cos(yaw),s=Math.sin(yaw),a=Math.cos(tilt),b=Math.sin(tilt);
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(uni("R"),false,[c,s*b,-s*a,-s,c*b,-c*a,0,a,b]);
    const dx=Math.abs(c)*bounds[0]+Math.abs(s)*bounds[1];
    const dy=Math.abs(s*b)*bounds[0]+Math.abs(c*b)*bounds[1]+Math.abs(a)*bounds[2];
    const pane=split?w/2:w;
    const sc=zoom*Math.min(pane*1.74/dx,h*1.51/dy);
    frame={w,h,sc,c,s,a,b};
    if(overlay&&scene&&!pick){
      const span=Math.max(...scene.dims)*scene.h;
      overlay(([x,y,z])=>{
        const [u,v,t]=[x,y,z].map((p,i)=>(p-scene.origin[i]-.5*scene.dims[i]*scene.h)/span);
        return [(pane+sc*(c*u-s*v))/(2*px),(h-sc*(s*b*u+c*b*v+a*t))/(2*px)];
      });
    }
    gl.uniform1i(uni("positionPick"),indexed?1:0);
    gl.uniform1i(uni("wire"),wire?1:0);
    gl.uniform3f(uni("scale"),sc/pane,sc/h,-.85);
    gl.uniform1i(uni("pick"),pick?1:0);
    // At 0% the entire surface is visible, including the wrap's allowance
    // outside the source lattice. The picking pass uses the same rule.
    gl.uniform1i(uni("slicing"),indexed&&section>0?1:0);
    gl.uniform1f(uni("section"),(section-.5)*bounds[1]-.00001);
    if(indexed){
      function surfacePart(start,length){
        const triangles=()=>gl.drawElements(gl.TRIANGLES,length,gl.UNSIGNED_INT,start*4);
        triangles();
        if(!section||pick)return;
        // A ray has odd crossing parity precisely inside the cut. Invert
        // once per clipped triangle, including back faces and cavity walls.
        gl.enable(gl.STENCIL_TEST);
        gl.clear(gl.STENCIL_BUFFER_BIT);
        gl.colorMask(false,false,false,false);
        gl.disable(gl.DEPTH_TEST);
        gl.stencilFunc(gl.ALWAYS,0,1);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.INVERT);
        triangles();
        gl.enable(gl.DEPTH_TEST);
        gl.colorMask(true,true,true,true);
        gl.stencilFunc(gl.EQUAL,1,1);
        gl.stencilOp(gl.KEEP,gl.KEEP,gl.KEEP);
        gl.uniform1i(uni("cap"),1);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
        gl.uniform1i(uni("cap"),0);
        gl.disable(gl.STENCIL_TEST);
      }
      if(split){
        gl.viewport(0,0,pane,h);
        if(wire)gl.uniform1i(uni("wire"),0);
        surfacePart(0,split);
        if(wire)gl.uniform1i(uni("wire"),1);
        gl.viewport(pane,0,pane,h);
      }
      surfacePart(split,count-split);
      return;
    }
    if(split){
      gl.viewport(0,0,pane,h);gl.drawArrays(gl.TRIANGLES,0,split);
      gl.viewport(pane,0,pane,h);
    }
    gl.drawArrays(gl.TRIANGLES,split,count-split);
  }
  function show(g,solid,zones,values,peak,optimised=false,original=null){
    wire=false;
    gl.uniform1i(uni("zebra"),0);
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
  function surface(g,mesh,lattice,field=null,peak=1,original=null,zebra=false,quads=null,palette=heat){
    scene=g;
    gl.uniform1i(uni("zebra"),zebra?1:0);
    const span=Math.max(...g.dims);
    bounds=g.dims.map(v=>v/span);
    const offset=(original?.mesh.positions.length??0)/3;
    let data=new Float32Array((offset+mesh.positions.length/3)*11);
    function append({positions:p,normals:n},values,base,color,ramp=palette,limit=peak){
      for(let i=0,k=base*11;i<p.length;i+=3,k+=11){
        const length=Math.hypot(n[i],n[i+1],n[i+2])||1;
        for(let j=0;j<3;j++){
          data[k+j]=((p[i+j]-g.origin[j])/g.h-.5*g.dims[j])/span;
          data[k+3+j]=n[i+j]/length;
        }
        data.set(!values?color:Number.isFinite(values[i/3])?ramp(values[i/3]/(limit||1)):[.51,.51,.51],k+6);
        data[k+10]=1;
      }
    }
    append(mesh,field,offset,lattice?[.94,.63,.32]:[.19,.74,.73]);
    let indices=mesh.indices;
    split=0;
    if(original){
      append(original.mesh,original.field,0,original.same?[.19,.74,.73]:[.67,.76,.8],original.palette,original.peak);
      split=original.mesh.indices.length;
      indices=new Uint32Array(split+mesh.indices.length);
      indices.set(original.mesh.indices);
      for(let i=0;i<mesh.indices.length;i++)indices[split+i]=offset+mesh.indices[i];
    }
    indexed=true;count=indices.length;
    wire=!!quads;
    const triangular=quads?.[0]?.length===3;
    gl.uniform1i(uni("triangleWire"),triangular?1:0);
    if(wire){
      // The reference pane can show a triangulated stress field while
      // the active pane shows the quad cage that it drove.
      const stride=triangular?3:4,perFace=triangular?3:6;
      const vertices=new Float32Array((offset+quads.length*stride)*11);
      vertices.set(data.subarray(0,offset*11));
      indices=new Uint32Array(split+quads.length*perFace);
      if(original)indices.set(original.mesh.indices);
      quads.forEach((face,i)=>{
        face.forEach((id,j)=>{
          const pos=(offset+i*stride+j)*11,source=(id+offset)*11;
          vertices.set(data.subarray(source,source+9),pos);
          vertices[pos+9]=j===1||(!triangular&&j===2)?1:0;
          vertices[pos+10]=j>1?1:0;
        });
        const k=offset+i*stride;
        indices.set(triangular?[k,k+1,k+2]:[k,k+1,k+2,k,k+2,k+3],split+i*perFace);
      });
      data=vertices;
      count=indices.length;
    }
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW);
    paint();
  }
  function brushMode(config){
    brush=config;
    const marks=config?.marks||[];
    gl.uniform1i(uni("nDots"),marks.length);
    if(marks.length){
      const span=Math.max(...scene.dims)*scene.h;
      gl.uniform4fv(uni("dots[0]"),marks.flatMap(({p,r})=>[
        ...p.map((x,k)=>(x-scene.origin[k]-scene.dims[k]*scene.h/2)/span),r/span]));
      gl.uniform3fv(uni("tint[0]"),marks.flatMap(m=>m.color));
    }
    canvas.style.cursor=config?.dab?"crosshair":"grab";
    paint();
  }
  // Read the depth of the visible fragment, then invert the orthographic
  // projection and rotation. No triangle search or mesh-space snapping.
  function stamp(e,point=brush?.dab){
    if(!point||!indexed||split||section||wire&&!linked)return;
    const rect=canvas.getBoundingClientRect(),data=new Uint8Array(4);
    paint(true);
    const {w,h,sc,c,s,a,b}=frame;
    const i=Math.floor((e.clientX-rect.left)*w/rect.width),j=h-1-Math.floor((e.clientY-rect.top)*h/rect.height);
    gl.readPixels(i,j,1,1,gl.RGBA,gl.UNSIGNED_BYTE,data);
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    if(!data[3])return;
    const x=(2*i+1-w)/sc,y=(2*j+1-h)/sc;
    const z=((data[0]+256*data[1]+65536*data[2])*2/16777215-1)/-.85;
    const pt=[c*x+s*b*y-s*a*z,-s*x+c*b*y-c*a*z,a*y+b*z];
    point(pt.map((v,k)=>scene.origin[k]+scene.h*(scene.dims[k]*.5+v*Math.max(...scene.dims))));
  }
  function orbit(){
    paint();
    linked?.camera({yaw,tilt,zoom});
  }
  canvas.oncontextmenu=e=>{if(brush)e.preventDefault();};
  canvas.onpointerdown=e=>{
    if(!e.isPrimary)return;
    canvas.setPointerCapture(e.pointerId);
    down={x:e.clientX,y:e.clientY,yaw,tilt,moved:false};
    if(brush?.dab&&e.button===0&&!e.shiftKey){
      down.drawing=true;brush.begin();stamp(e);
    }
  };
  canvas.onpointermove=e=>{
    if(!e.isPrimary)return;
    if(brush?.hover&&frame)brush.hover(e,frame.sc*canvas.clientWidth/frame.w/(Math.max(...scene.dims)*scene.h));
    if(!down)return;
    if(down.drawing){stamp(e);return;}
    const x=e.clientX-down.x,y=e.clientY-down.y;
    if(Math.hypot(x,y)>4)down.moved=true;
    if(down.moved){
      yaw=down.yaw+x*.008;tilt=Math.min(1.57,Math.max(-1.57,down.tilt+y*.008));orbit();
    }
  };
  canvas.onpointerup=e=>{
    if(!e.isPrimary)return;
    if(down?.drawing){stamp(e);down=null;brush?.end?.();return;}
    if(linked&&down&&!down.moved&&e.button===0)stamp(e,linked.pick);
    if(down&&!down.moved&&count&&!indexed){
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
  canvas.onlostpointercapture=()=>{if(down?.drawing)brush?.end?.();down=null;};
  canvas.onpointerleave=()=>brush?.hover?.(null);
  canvas.onwheel=e=>{e.preventDefault();zoom=Math.min(linked?120:6,Math.max(.4,zoom*Math.exp(-e.deltaY*.001)));orbit();};
  function reset(){yaw=.46;tilt=.42;zoom=1;paint();}
  canvas.ondblclick=()=>{if(!brush?.dab&&!linked)reset();};
  new ResizeObserver(()=>paint()).observe(canvas);
  return {show,reset,surface,brushMode,cut(t){section=t;paint();},
    follow(camera){({yaw,tilt,zoom}=camera);paint();},
    probe(point,radius){
      const span=Math.max(...scene.dims)*scene.h;
      gl.uniform4f(uni("probe"),...point.map((x,k)=>(x-scene.origin[k]-scene.dims[k]*scene.h/2)/span),radius/span);
      paint();
    },
    along([x,y,z],magnification=1){yaw=Math.atan2(x,y);tilt=-Math.asin(Math.max(-1,Math.min(1,z)));zoom=magnification;paint();},
    preview(){yaw=.27;tilt=.20;zoom=1.09;paint();return canvas.toDataURL("image/webp",.89);}};
}
