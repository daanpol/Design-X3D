import {readStl} from "./mesh.js";

export function solidView(canvas,vertex,fragment,wing=false){
  const gl=canvas.getContext("webgl2",{antialias:true,alpha:true});
  if(!gl)throw Error("3D view requires WebGL 2.");
  const program=gl.createProgram();
  for(const [type,src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
    const s=gl.createShader(type);
    gl.shaderSource(s,src);gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(program,s);
  }
  gl.linkProgram(program);
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("Model shader link failed.");
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const uniform=name=>gl.getUniformLocation(program,name);
  const v=gl.createBuffer(),n=gl.createBuffer(),f=gl.createBuffer();
  let yaw=wing?1.18:.56,tilt=wing ? .89 : .245,zoom=1,styled=true,count=0,handle,mesh,row,overlay;
  function draw(width,height){
    if(!count||(!canvas.clientWidth&&!width))return;
    const dpr=Math.min(devicePixelRatio,2);
    const w=canvas.width=width||canvas.clientWidth*dpr,h=canvas.height=height||canvas.clientHeight*dpr;
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const a=Math.sin(yaw),b=Math.cos(yaw),s=Math.sin(tilt),c=Math.cos(tilt);
    gl.uniformMatrix3fv(uniform("R"),false,[b,a*s,-a*c,-a,b*s,-b*c,0,c,s]);
    let scale=zoom*Math.min(w*.85/4550,h*.77/(1450*c+Math.abs(s)*Math.hypot(4300*a,1800*b)));
    if(wing){
      let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
      for(let j=0;j<mesh.length;j+=3){
        const x=b*mesh[j]-a*mesh[j+1],y=s*(a*mesh[j]+b*mesh[j+1])+c*mesh[j+2];
        left=Math.min(left,x);right=Math.max(right,x);bottom=Math.min(bottom,y);top=Math.max(top,y);
      }
      scale=zoom*Math.min(w*.90/(right-left),h*.80/(top-bottom));
      gl.uniform2f(uniform("origin"),(left+right)*.5,(top+bottom)*.5);
      const [root,taper,sweep]=row.params;
      gl.uniform4f(uniform("plan"),root*1000,taper,Math.tan(sweep*Math.PI/180),row.mount*1000);
      gl.uniform1f(uniform("centre"),row.cg*1000);
      if(styled===5&&row.load?.length===38)gl.uniform1fv(uniform("loads[0]"),row.load);
      if(overlay)overlay(([x,y,z])=>[
        (w/2+scale*(b*x-a*y-(left+right)*.5))/dpr,
        (h/2-scale*(s*(a*x+b*y)+c*z-(top+bottom)*.5))/dpr
      ]);
    }
    gl.uniform2f(uniform("scale"),2*scale/w,2*scale/h);
    gl.uniform1i(uniform("paint"),styled);
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
  }
  function display(bytes,model){
    displayMesh(readStl(bytes),model);
  }
  function displayMesh(m,model){
    mesh=m.positions;row=model;
    for(const [loc,buf,data] of [[0,v,m.positions],[1,n,m.normals]]){
      gl.bindBuffer(gl.ARRAY_BUFFER,buf);
      gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc,3,gl.FLOAT,false,0,0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,f);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.indices,gl.STATIC_DRAW);count=m.indices.length;
    draw();
  }
  function reset(side=false){yaw=wing?(side?Math.PI/2:1.18):(side?0:.56);tilt=wing?(side?Math.PI/2:.89):(side?0:.245);zoom=1;draw();}
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);handle={x:e.clientX,y:e.clientY,yaw,tilt};};
  canvas.onlostpointercapture=()=>{handle=null;};
  canvas.onpointermove=e=>{
    if(!handle)return;
    yaw=handle.yaw+(e.clientX-handle.x)*.008;
    tilt=Math.max(-1.55,Math.min(1.55,handle.tilt+(e.clientY-handle.y)*.008));draw();
  };
  canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.4,Math.min(4,zoom*Math.exp(-e.deltaY*.001)));draw();};
  canvas.ondblclick=()=>reset();
  new ResizeObserver(()=>draw()).observe(canvas);
  return {display,displayMesh,reset,style(flag){styled=flag;draw();},
    overlay(fn){overlay=fn;draw();},
    camera(y,t){yaw=y;tilt=t;zoom=1;draw();},
    thumbnail(bytes,target,model){
    if(wing){
      yaw=Math.PI/2;tilt=model.cage ? .23 : Math.PI/2;zoom=1;display(bytes,model);
      const height=model.cage?180:265;
      draw(520,height);target.width=520;target.height=height;target.getContext('2d').drawImage(canvas,0,0);return;
    }
    display(bytes);yaw=.28;tilt=.13;zoom=1.08;draw(500,205);
    target.width=500;target.height=205;target.getContext("2d").drawImage(canvas,0,0);
  }};
}
