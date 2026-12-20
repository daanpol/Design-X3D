import {evaluate, sub, dot, cross, unit} from "./surface.mjs";

const vertex = '#version 300 es\n' + [
  'layout(location=0) in vec3 p;',
  'layout(location=1) in vec3 normal;',
  'layout(location=2) in float error;',
  'out vec3 n; out vec3 pos; out float amount;',
  'uniform mat3 turn; uniform vec3 center; uniform vec3 scale;',
  'void main(){pos=turn*(p-center);gl_Position=vec4(pos*scale,1.);n=turn*normal;amount=error;}'
].join('\n');

const fragment = '#version 300 es\n' + [
  'precision highp float; in vec3 n; in vec3 pos; in float amount;',
  'out vec4 color; uniform int mode;',
  'void main(){',
  ' vec3 N=normalize(n); if(N.z<0.)N=-N;',
  ' float light=max(0.,dot(N,normalize(vec3(-.48,.78,.45))));',
  ' vec3 r=reflect(vec3(0.,0.,-1.),N);',
  ' float high=pow(max(0.,dot(r,normalize(vec3(-.5,.4,.7)))),22.);',
  ' float edge=pow(1.-N.z,3.);',
  ' vec3 paint=mix(vec3(.015,.18,.20),vec3(.07,.62,.56),light);',
  ' if(mode==2)paint=mix(vec3(.14,.21,.27),vec3(.57,.68,.73),light);',
  ' float stripe=smoothstep(.72,.86,r.y)-smoothstep(.88,.96,r.y);',
  ' vec3 result=paint+vec3(.68,.9,.95)*(.5*high+.18*stripe+.36*edge);',
  ' if(mode==3){',
  '  vec3 low=vec3(.056,.25,.54), mid=vec3(.09,.79,.69), hot=vec3(1.,.84,.32), peak=vec3(.94,.23,.09);',
  '  result=mix(mix(low,mid,min(1.,amount*3.)),mix(hot,peak,clamp(amount*3.-2.,0.,1.)),clamp(amount*3.-1.,0.,1.));',
  '  result*=.84+.16*light;',
  ' }',
  ' if(mode==4)result*=.68;',
  ' if(mode==9)result=mix(vec3(.12,.19,.25),vec3(.39,.5,.56),light);',
  ' if(mode==10)result=vec3(.06,.13,.20);',
  ' if(mode==8){',
  '   result=amount<0.?mix(vec3(.29,.37,.45),vec3(.69,.78,.83),light):',
  '     (amount>1.?vec3(.98,.21,.08):mix(vec3(.01,.65,.66),vec3(1.,.79,.19),amount*amount));',
  '   result*=.78+.22*light;',
  ' }',
  ' if(mode==6){',
  '   vec3 blue=vec3(.09,.17,.42), cyan=vec3(.025,.69,.79), gold=vec3(1.,.84,.28), red=vec3(.87,.18,.09);',
  '   float t=clamp(amount,0.,1.);',
  '   result=mix(mix(blue,cyan,min(1.,3.*t)),mix(gold,red,max(0.,3.*t-2.)),clamp(3.*t-1.,0.,1.));',
  ' }',
  ' if(mode==7)result=mix(mix(vec3(.09,.23,.55),vec3(.96,.97,.94),min(1.,amount*2.)),vec3(.94,.29,.075),max(0.,amount*2.-1.));',
  ' if(mode==5){',
  '  float wave=sin(30.*(r.y+.28*r.x));',
  '  float aa=max(.02,fwidth(wave)*.65);',
  '  result=mix(vec3(.045,.095,.12),vec3(.92,.98,.98),smoothstep(-aa,aa,wave));',
  ' }',
  ' color=vec4(result,1.);',
  '}'
].join('\n');

function renderer(canvas) {
  const gl=canvas.getContext("webgl2",{antialias:true,alpha:true});
  if(!gl)throw Error("WebGL 2 is required for the cage viewport.");
  const program=gl.createProgram();
  for(const [type,code] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const shader=gl.createShader(type);
    gl.shaderSource(shader,code); gl.compileShader(shader);
    if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program,shader);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const buffer=gl.createBuffer(), index=gl.createBuffer();
  const loc=key=>gl.getUniformLocation(program,key);
  const rotation=loc("turn"),center=loc("center"),scale=loc("scale"),mode=loc("mode");
  gl.enable(gl.DEPTH_TEST);
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
  for(let i=0;i<3;i++){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,i===2?1:3,gl.FLOAT,false,28,i*12);
  }
  let top=0,all=0,lines=0,mapped=false;
  function upload(grid,doc,metric,source) {
    mapped=!!metric?.solid;
    const {cols:w,rows:h,points}=grid;
    const data=[],faces=[];
    const p=(x,y)=>points[y*w+x];
    const shifted=a=>a.map((v,k)=>v-doc.direction[k]*doc.depth);
    for(let j=0;j<h;j++)for(let i=0;i<w;i++){
      const n=unit(cross(sub(p(Math.min(w-1,i+1),j),p(Math.max(0,i-1),j)),
                          sub(p(i,Math.min(h-1,j+1)),p(i,Math.max(0,j-1)))));
      data.push(...p(i,j),...n,metric?metric.deltas[j*w+i]/Math.max(metric.max,1e-10):0);
      if(i<w-1&&j<h-1){
        const k=j*w+i;
        faces.push(k,k+1,k+w+1,k,k+w+1,k+w);
      }
    }
    top=faces.length;
    if(!source){
      for(let i=0;i<points.length;i++){
        data.push(...shifted(points[i]),-data[i*7+3],-data[i*7+4],-data[i*7+5],0);
      }
      for(let i=0;i<top;i++)faces.push(points.length+faces[i]);
      function side(a,b){
        const c=shifted(a),d=shifted(b),n=unit(cross(sub(b,a),doc.direction));
        const start=data.length/7;
        for(const pt of [a,b,c,d])data.push(...pt,...n,0);
        faces.push(start,start+1,start+2,start+1,start+2,start+3);
      }
      for(let i=1;i<w;i++){side(p(i-1,0),p(i,0));side(p(i,h-1),p(i-1,h-1));}
      for(let j=1;j<h;j++){side(p(0,j),p(0,j-1));side(p(w-1,j-1),p(w-1,j));}
    }
    all=faces.length;
    if(metric?.mesh){
      for(let j=0;j<h;j++)for(let i=0;i<w;i++){
        const k=j*w+i;
        if(i+1<w)faces.push(k,k+1);
        if(j+1<h)faces.push(k,k+w);
      }
    }
    lines=faces.length-all;
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.DYNAMIC_DRAW);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint32Array(faces),gl.DYNAMIC_DRAW);
  }
  function draw(view,origin,axes,zoom,w,h,span){
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix3fv(rotation,false,[0,1,2].flatMap(k=>axes.map(a=>a[k])));
    gl.uniform3fv(center,origin);
    gl.uniform3f(scale,2*zoom/w,2*zoom/h,-.1/span);
    gl.uniform1i(mode,view==="source"?2:view==="error"?3:view==="zebra"?5:
      view==="pressure"?6:view==="change"?7:view==="zone"?8:1);
    if(lines){gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(1,1);}
    gl.drawElements(gl.TRIANGLES,top,gl.UNSIGNED_INT,0);
    if(all>top){
      gl.uniform1i(mode,mapped?9:4);
      gl.drawElements(gl.TRIANGLES,all-top,gl.UNSIGNED_INT,top*4);
    }
    if(lines){
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.uniform1i(mode,10);
      gl.drawElements(gl.LINES,lines,gl.UNSIGNED_INT,all*4);
    }
  }
  return {upload,draw};
}

// Draw a family at one scale, sharing a single WebGL context across thumbnails.
export function thumbnails(){
  const buffer=document.createElement("canvas");
  buffer.width=480;buffer.height=260;
  const scene=renderer(buffer);
  return (canvas,doc,domain)=>{
    const yaw=-.32,tilt=.43;
    const a=Math.sin(yaw),b=Math.cos(yaw),s=Math.sin(tilt),c=Math.cos(tilt);
    const axes=[[b,-a,0],[a*s,b*s,c],[-a*c,-b*c,s]];
    const [w,h]=axes.map(axis=>dot(axis.map(Math.abs),domain.size));
    const zoom=.98*Math.min(buffer.width/w,buffer.height/h);
    scene.upload(evaluate(doc,65,41),doc,null,false);
    scene.draw("surface",domain.center,axes,zoom,buffer.width,buffer.height,Math.hypot(...domain.size));
    canvas.width=buffer.width;canvas.height=buffer.height;
    canvas.getContext("2d").drawImage(buffer,0,0);
  };
}

export function viewport(canvas,overlay,handlers) {
  const scene=renderer(canvas), ctx=overlay.getContext("2d");
  let doc,view,selected,origin,span,w,h,scale,axes,handle,screen=[],queued=false;
  let yaw=-.44,tilt=.64,zoom=1,fitWidth,fitHeight;
  function camera(){
    const a=Math.sin(yaw),b=Math.cos(yaw),s=Math.sin(tilt),c=Math.cos(tilt);
    return [[b,-a,0],[a*s,b*s,c],[-a*c,-b*c,s]];
  }
  function reset(){
    yaw=handlers.aero?-.18:-.44;tilt=handlers.aero?1.12:.64;zoom=1;
    // Keep the mapped top visible for vertical and inverted extrusions too.
    if(!handlers.aero&&dot(camera()[2],doc.direction)<.5){
      const [x,y,z]=doc.direction;
      yaw=Math.atan2(-x,-y)+.35;
      tilt=.72*Math.asin(Math.min(1,Math.max(-1,z)))+.18;
    }
    axes=camera();
    const bottom=doc.points.map(p=>p.map((x,k)=>x-doc.depth*doc.direction[k]));
    const bounds=[...doc.source.points,...doc.points,...bottom];
    const ranges=axes.map(axis=>{
      const all=bounds.map(p=>dot(p,axis));
      return [Math.min(...all),Math.max(...all)];
    });
    const mid=ranges.map(([a,b])=>(a+b)/2);
    origin=[0,1,2].map(k=>dot(axes.map(axis=>axis[k]),mid));
    span=Math.max(1,Math.hypot(...ranges.map(([a,b])=>b-a)));
    [fitWidth,fitHeight]=ranges.map(([a,b])=>Math.max(b-a,.01));
    request();
  }
  function request(){
    if(!queued){queued=true;requestAnimationFrame(draw);}
  }
  function project(p){
    const v=sub(p,origin);
    return [w/2+scale*dot(axes[0],v),h/2-scale*dot(axes[1],v),dot(axes[2],v)];
  }
  function draw(){
    queued=false;
    if(!doc)return;
    w=overlay.clientWidth;h=overlay.clientHeight;
    if(!w||!h)return;
    const dpr=Math.min(devicePixelRatio,2);
    for(const c of [canvas,overlay]){
      const x=Math.round(w*dpr),y=Math.round(h*dpr);
      if(c.width!==x||c.height!==y){c.width=x;c.height=y;}
    }
    axes=camera();
    scale=zoom*Math.min(w*(handlers.aero ? .89 : .82)/fitWidth,h*.76/fitHeight,(handlers.aero?2.45:1.8)*h/span);
    scene.draw(view,origin,axes,scale,w,h,span);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,w,h);
    screen=doc.points.map(project);
    if(view==="cage") {
      const locks=new Set(doc.pins);
      ctx.beginPath();
      for(let i=0;i<screen.length;i++){
        const [x,y]=screen[i];
        for(const other of [i%doc.cols?i-1:-1,i-doc.cols]){
          if(other<0)continue;
          ctx.moveTo(x,y);ctx.lineTo(screen[other][0],screen[other][1]);
        }
      }
      ctx.lineWidth=2.6;ctx.strokeStyle="#102e3966";ctx.stroke();
      ctx.lineWidth=1.1;ctx.strokeStyle="#ffffffcd";ctx.stroke();
      const order=screen.map((_,i)=>i).sort((a,b)=>screen[a][2]-screen[b][2]);
      for(const i of selected==null?order:[...order.filter(i=>i!==selected),selected]){
        const [x,y]=screen[i], chosen=i===selected, pinned=locks.has(i);
        const r=chosen?6:doc.cols>12?2.8:4;
        if(chosen){
          ctx.beginPath();ctx.arc(x,y,11,0,Math.PI*2);ctx.strokeStyle="#ff601d";ctx.lineWidth=2;ctx.stroke();
        }
        ctx.beginPath();
        if(pinned)ctx.rect(x-r,y-r,2*r,2*r);else ctx.arc(x,y,r,0,Math.PI*2);
        ctx.fillStyle=chosen?"#f35016":pinned?"#20333b":"#fff";ctx.fill();
        ctx.lineWidth=1.6;ctx.strokeStyle=chosen||pinned?"white":"#16454b";ctx.stroke();
      }
    }
    ctx.lineWidth=2;ctx.font="bold 11px monospace";ctx.textAlign="center";
    for(let i=0;i<3;i++){
      const x=axes[0][i],y=-axes[1][i];
      ctx.fillStyle=ctx.strokeStyle=["#c34721","#137d64","#3062ac"][i];
      ctx.beginPath();ctx.moveTo(48,h-45);ctx.lineTo(48+24*x,h-45+24*y);ctx.stroke();
      ctx.fillText("XYZ"[i],48+34*x,h-41+34*y);
    }
  }
  function update(data,which,key,metric,home=false){
    doc=data;view=which;selected=key;
    if(home||!origin)reset();
    const src=view==="source", heat=view==="error";
    const grid=metric?.grid??(src?doc.source:heat?evaluate(doc,doc.source.cols,doc.source.rows):
      view==="zebra"?evaluate(doc,161,101):evaluate(doc,83,55));
    scene.upload(grid,doc,heat||metric?.grid?metric:null,src||(!metric?.solid&&(heat||!!metric?.grid)));request();
  }
  function hit(e){
    if(view!=="cage"||handlers.readOnly)return -1;
    let key=-1, best=e.pointerType==="touch"?20:11;
    screen.forEach(([x,y],i)=>{
      const d=Math.hypot(e.offsetX-x,e.offsetY-y);
      if(d<best){key=i;best=d;}
    });
    return key;
  }
  overlay.onpointerdown=e=>{
    if(handle||!doc||e.button!==0)return;
    const key=hit(e);
    handle={key,id:e.pointerId,x:e.clientX,y:e.clientY,yaw,tilt,drag:false};
    overlay.setPointerCapture(e.pointerId);
    if(key>=0){
      selected=key;
      handle.p=doc.points[key].slice();
      handlers.choose(key);request();
    }
  };
  overlay.onpointermove=e=>{
    if(!handle){overlay.style.cursor=hit(e)<0?"grab":"move";return;}
    if(handle.id!==e.pointerId)return;
    const x=e.clientX-handle.x,y=e.clientY-handle.y;
    if(!handle.drag&&Math.hypot(x,y)<3)return;
    if(handle.key<0){
      yaw=handle.yaw+x*.008;
      tilt=Math.max(-1.56,Math.min(1.56,handle.tilt+y*.008));request();
    }else{
      if(handlers.pinOnly)return;
      const k=handlers.axis();
      const pos=handle.p.slice();
      if(k<0){
        for(let i=0;i<3;i++)pos[i]+=(x*axes[0][i]-y*axes[1][i])/scale;
      }else{
        const a=axes[0][k],b=axes[1][k];
        pos[k]+=(a*x-b*y)/(Math.max(.09,a*a+b*b)*scale);
      }
      handlers.move(handle.key,pos,!handle.drag);
    }
    handle.drag=true;
  };
  overlay.onlostpointercapture=()=>{handle=null;};
  overlay.onwheel=e=>{e.preventDefault();zoom=Math.max(.35,Math.min(6,zoom*Math.exp(-e.deltaY*.001)));request();};
  overlay.ondblclick=reset;
  new ResizeObserver(request).observe(overlay);
  return {update,reset};
}
