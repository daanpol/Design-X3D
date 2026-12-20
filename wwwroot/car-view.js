import {readStl} from "./mesh.js";

// Only material shading is decorative. All vertices are from the simulated STL.
const vertex="#version 300 es\n"+[
  "layout(location=0) in vec3 p; layout(location=1) in vec3 n;",
  "uniform mat3 R; uniform vec2 scale; out vec3 pos; out vec3 normal;",
  "void main(){pos=p;normal=n;vec3 q=R*(p-vec3(2150,0,725));",
  "gl_Position=vec4(q.xy*scale,-q.z/4200.,1.);}"
].join("\n");
const fragment="#version 300 es\n"+[
  "precision highp float; in vec3 pos; in vec3 normal; uniform mat3 R; uniform bool paint; out vec4 color;",
  "float sq(float t){return t*t;}",
  "void main(){",
  "vec3 N=normalize(normal),F=normalize(cross(dFdx(pos),dFdy(pos)));",
  "if(dot(N,F)<.76)N=F;",
  "vec3 eye=vec3(0,0,1)*R; vec3 ray=reflect(-eye,N);",
  "float x=pos.x,y=abs(pos.y),z=pos.z;",
  "if(y>635.&&z<735.){N=F;ray=reflect(-eye,N);}",
  "float top=smoothstep(-.4,.85,N.z);",
  "float key=max(dot(N,normalize(vec3(-.6,-.5,.9))),0.);",
  "float edge=pow(1.-clamp(dot(N,eye),0.,1.),3.);",
  "float strip=exp(-sq((ray.z-.35)*9.))+.4*exp(-sq((ray.z-.72)*12.));",
  "float k=.53+.41*key+.18*top;",
  "vec3 ink=vec3(.035,.56,.58);",
  "vec3 finish=ink*k+vec3(.55,.75,.8)*(.35*strip+.3*edge+.27*top);",
  "if(!paint)finish=vec3(.68,.75,.79)*k+.13*strip;",
  "if(paint){",
  "float hub=x<2150.?825.:3475.;vec2 q=vec2(x-hub,z-322.);float r=length(q);",
  "bool side=y>555.&&z>861.&&z<1360.-.000125*sq(x-2480.)&&x>1030.+(z-850.)*.84&&x<3910.-(z-855.)*.57;",
  "bool windscreen=x<1620.&&z>915.&&z<1350.&&y<650.-(z-915.)*.16;",
  "bool rear=x>3590.&&z>906.&&z<1350.&&y<596.;",
  "if(side||windscreen||rear){",
  "finish=vec3(.035,.083,.117)+vec3(.24,.34,.40)*(.1+top*.62+.37*strip+.24*edge);",
  "if(side&&(abs(x-2330.)<44.||abs(x+(z-860.)*.32-3330.)<27.))finish*=.31;",
  "}",
  "if(y>800.&&z<860.&&z>250.){",
  "if(abs(x-2290.)<4.||abs(x-1200.+(z-400.)*.16)<3.||abs(x-3250.+(z-550.)*.3)<4.)finish*=.55;",
  "if(abs(z-774.)<12.&&(abs(x-2125.)<73.||abs(x-3090.)<73.))finish*=.37;",
  "}",
  "if(z<219.)finish*=.33;",
  "if(x<300.&&z>398.+x*.26&&z<470.+x*.26&&y>408.)finish=vec3(.89,.99,1.);",
  "if(x<48.&&z<358.&&z>238.&&y<540.)finish=vec3(.035,.06,.073);",
  "if(x>4080.&&z>680.&&z<759.&&y>334.)finish=vec3(.84,.09,.04);",
  "if(r<363.&&y>644.){",
  "finish=vec3(.035,.046,.054)+.067*key+.035*strip;",
  "if(r>324.)finish*=.56;",
  "if(y>899.5){",
  "if(r<236.){finish=vec3(.115,.145,.154);float a=atan(q.y,q.x);",
  "if(abs(sin(5.*a+.32*r/235.))<.32||r>211.||r<62.)finish=vec3(.6,.68,.71)*(.87+.22*sin(a));",
  "if(r<39.)finish=vec3(.057,.12,.15);",
  "}else if(abs(r-277.)<2.||abs(r-297.)<2.)finish*=1.35;",
  "}",
  "}",
  "}",
  "color=vec4(finish,1.);}"
].join("\n");

export function carView(canvas){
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
  if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error("Car shader link failed.");
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const uniform=name=>gl.getUniformLocation(program,name);
  const v=gl.createBuffer(),n=gl.createBuffer(),f=gl.createBuffer();
  let yaw=.56,tilt=.245,zoom=1,styled=true,count=0,handle;
  function draw(width,height){
    if(!count||(!canvas.clientWidth&&!width))return;
    const dpr=Math.min(devicePixelRatio,2);
    const w=canvas.width=width||canvas.clientWidth*dpr,h=canvas.height=height||canvas.clientHeight*dpr;
    gl.viewport(0,0,w,h);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    const a=Math.sin(yaw),b=Math.cos(yaw),s=Math.sin(tilt),c=Math.cos(tilt);
    gl.uniformMatrix3fv(uniform("R"),false,[b,a*s,-a*c,-a,b*s,-b*c,0,c,s]);
    const scale=zoom*Math.min(w*.85/4550,h*.77/(1450*c+Math.abs(s)*Math.hypot(4300*a,1800*b)));
    gl.uniform2f(uniform("scale"),2*scale/w,2*scale/h);
    gl.uniform1i(uniform("paint"),styled);
    gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_INT,0);
  }
  function display(bytes){
    const m=readStl(bytes);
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
  function reset(side=false){yaw=side?0:.56;tilt=side?0:.245;zoom=1;draw();}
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
  return {display,reset,style(flag){styled=flag;draw();},thumbnail(bytes,target){
    display(bytes);yaw=.28;tilt=.13;zoom=1.08;draw(500,205);
    target.width=500;target.height=205;target.getContext("2d").drawImage(canvas,0,0);
  }};
}
