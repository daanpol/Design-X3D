import {createViewer} from "./viewer.js";

// Orient a display copy along the same axes as the CFD mask. Only the
// original, millimetre-scale mesh goes into PicoGK.
export function solidDisplay(canvas){
  let viewer;
  return (bytes,axis)=>{
    const data=new DataView(bytes.slice(0));
    if(data.byteLength!==84+50*data.getUint32(80,true))throw Error("Invalid preview mesh.");
    const min=[Infinity,Infinity,Infinity],max=min.map(x=>-x);
    for(let t=96;t<data.byteLength;t+=50)for(let i=t;i<t+36;i+=12)for(let j=0;j<3;j++){
      const v=data.getFloat32(i+4*j,true);
      min[j]=Math.min(min[j],v);max[j]=Math.max(max[j],v);
    }
    const center=min.map((x,j)=>(x+max[j])/2);
    const size=min.map((x,j)=>max[j]-x);
    const length=size["XYZ".indexOf(axis)];
    const cross=Math.max(...size.filter((_,k)=>"XYZ"[k]!==axis));
    const scale=76/Math.max(cross,length/Math.min(1.7,canvas.clientWidth/canvas.clientHeight));
    for(let t=96;t<data.byteLength;t+=50)for(let i=t;i<t+36;i+=12){
      const [x,y,z]=center.map((c,j)=>(data.getFloat32(i+4*j,true)-c)*scale);
      const point=axis==="X"?[x,y,z]:axis==="Y"?[y,-x,z]:[z,y,-x];
      point.forEach((value,j)=>data.setFloat32(i+4*j,value,true));
    }
    viewer??=createViewer(canvas);
    viewer.display(data.buffer,{view:"Recovery",design:{height:20,loft:true}});
    viewer.reset();
  };
}

// Pixel centres represent CFD nodes. Both cuts have two streamwise cells
// per transverse cell count. The trace overlay follows in-plane velocity.
const colors={
  speed:[[0,"#101334"],[.56,"#262467"],[.87,"#17437d"],[.985,"#10618a"],[1.015,"#007e98"],
    [1.046,"#0cc8bb"],[1.078,"#98e994"],[1.11,"#ffe273"],[1.17,"#f35c25"],[1.25,"#b41f28"]],
  axial:[[-.5,"#fda663"],[-.05,"#f55637"],[0,"#531f55"],[.7,"#23265b"],[.96,"#18467b"],
    [1,"#135e8d"],[1.05,"#17bdbb"],[1.18,"#fbec9d"]],
  pressure:[[-.6,"#102d79"],[-.25,"#1577ca"],[-.12,"#4ccfdf"],[0,"#183557"],
    [.12,"#fea455"],[.3,"#fb532e"],[1,"#a61734"]]
};

function ramp(stops){
  const rgb=stops.map(([x,hex])=>[x,...hex.slice(1).match(/../g).map(s=>parseInt(s,16))]);
  return value=>{
    let i=1;
    while(i<rgb.length-1&&rgb[i][0]<value)i++;
    const a=rgb[i-1],b=rgb[i],t=Math.min(1,Math.max(0,(value-a[0])/(b[0]-a[0])));
    return [1,2,3].map(k=>a[k]+(b[k]-a[k])*t);
  };
}

export function fieldDisplay(canvas,probe){
  const ctx=canvas.getContext("2d");
  let report, data, plane, quantity, close, lines, transform;
  const offset=(x,y)=>4*((plane*report.input.width+y)*report.input.width*2+x);
  function paint(){
    if(!canvas.clientWidth)return;
    const dpr=Math.min(devicePixelRatio,2);
    const w=canvas.clientWidth,h=canvas.clientHeight;
    canvas.width=w*dpr;canvas.height=h*dpr;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    if(!report){
      ctx.strokeStyle="#ffffff12";ctx.lineWidth=1;
      for(let x=0;x<w;x+=24){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
      for(let y=0;y<h;y+=24){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
      return;
    }
    const n=report.input.width;
    const step=close?Math.min(w/1.05,Math.max(w/1.26,h/.64))/n:Math.min(w/2,h)/n;
    const left=close?w*.36-step*n*.625:(w-step*2*n)/2;
    const top=(h-step*n)/2;
    transform={left,top,step};
    const image=document.createElement("canvas");
    image.width=2*n;image.height=n;
    const temp=image.getContext("2d"),frame=temp.createImageData(2*n,n),col=ramp(colors[quantity]);
    const channel={speed:0,pressure:3,axial:1}[quantity];
    for(let y=0;y<n;y++)for(let x=0;x<2*n;x++){
      const i=offset(x,y),j=4*((n-y-1)*2*n+x);
      const rgb=data[i]<0?[229,235,237]:col(data[i+channel]);
      frame.data.set([...rgb,255],j);
    }
    temp.putImageData(frame,0,0);
    ctx.drawImage(image,left,top,2*n*step,n*step);
    ctx.save();ctx.translate(left,top+n*step);ctx.scale(step,-step);
    if(lines)streamlines(n,step);
    ctx.fillStyle="#eef2ef";
    for(let y=0;y<n;y++)for(let x=0;x<2*n;x++)
      if(data[offset(x,y)]<0)ctx.fillRect(x,y,1.04,1.04);
    if(report.road&&!plane){
      const face=report.road.face;
      ctx.fillStyle="#233849";
      ctx.fillRect(0,0,2*n,face);
      ctx.fillStyle="#95b0c1";
      ctx.fillRect(0,face-2/step,2*n,2/step);
      ctx.save();ctx.translate(0,face);ctx.scale(1/step,-1/step);
      ctx.font="600 12px monospace";ctx.fillStyle="#cfe4ee";
      const from=Math.max(0,-left),to=Math.min(2*n*step,w-left);
      ctx.textAlign="center";
      const count=Math.max(1,Math.floor((to-from)/155));
      for(let j=0;j<count;j++)ctx.fillText("ROAD  "+report.road.speed+" m/s →",from+(j+.5)*(to-from)/count,22);
      ctx.restore();
    }
    ctx.restore();
  }

  function streamlines(n,scale){
    const sample=(x,y)=>{
      if(x<.5||x>=2*n-1||y<.5||y>=n-1)return null;
      if(data[offset(Math.floor(x),Math.floor(y))]<0)return null;
      const i=Math.floor(x-.5),j=Math.floor(y-.5),dx=x-i-.5,dy=y-j-.5;
      const a=offset(i,j),b=offset(i,j+1);
      const at=k=>(data[a+k]*(1-dx)+data[a+4+k]*dx)*(1-dy)+(data[b+k]*(1-dx)+data[b+4+k]*dx)*dy;
      const u=at(1),v=at(2),r=Math.hypot(u,v);
      return r<.015?null:[u/r,v/r];
    };
    ctx.lineWidth=.85/scale;
    ctx.strokeStyle="#ffffff76";ctx.fillStyle="#ffffffa5";
    const spacing=Math.max(1.7,Math.min(4,15/scale));
    let line=0;
    for(let j=n/2-Math.floor(n/2/spacing)*spacing+.33*spacing;j<n-1;j+=spacing){
      let x=1,y=j;
      const marks=[];
      ctx.beginPath();ctx.moveTo(x,y);
      const stride=Math.max(24,Math.round(155/scale/.48));
      for(let k=0;k<6*n;k++){
        const a=sample(x,y);if(!a)break;
        const b=sample(x+.24*a[0],y+.24*a[1]);if(!b)break;
        x+=.48*b[0];y+=.48*b[1];
        ctx.lineTo(x,y);
        if((k+line*23)%stride===0)marks.push([x,y,...b]);
      }
      ctx.stroke();
      for(const [x,y,a,b] of marks){
        const r=1/scale;
        ctx.beginPath();ctx.moveTo(x+4*r*a,y+4*r*b);
        ctx.lineTo(x-r*(3*a-1.6*b),y-r*(3*b+1.6*a));
        ctx.lineTo(x-r*(3*a+1.6*b),y-r*(3*b-1.6*a));
        ctx.closePath();ctx.fill();
      }
      line++;
    }
  }
  canvas.onpointermove=e=>{
    if(!report||!transform)return;
    const {left,top,step}=transform,n=report.input.width;
    const x=Math.floor((e.offsetX-left)/step),y=n-1-Math.floor((e.offsetY-top)/step);
    if(x<0||x>=2*n||y<0||y>=n)return probe("");
    const i=offset(x,y),speed=report.input.speed;
    if(!plane&&report.road&&y<report.road.face)return probe("Moving road · "+report.road.speed+" m/s · fixed tyre contacts");
    if(data[i]<0)return probe("Solid · PicoGK mask");
    probe((data[i]*speed).toFixed(2)+" m/s · "+(data[i+3]*.5*report.density*speed**2).toFixed(2)+" Pa · Cp "+data[i+3].toFixed(3));
  };
  canvas.onpointerleave=()=>probe("");
  new ResizeObserver(paint).observe(canvas);
  return (run,fields,mode,slice,zoom,paths)=>{
    report=run;data=fields;plane=slice;quantity=mode;close=zoom;lines=paths;
    paint();
    if(!report)return;
    const stops=colors[quantity],low=stops[0][0],high=stops.at(-1)[0];
    const speed=report.input.speed,pressure=quantity==="pressure";
    const label=v=>pressure?Math.round(v*.5*report.density*speed**2)+" Pa":(speed*v).toFixed(1)+" m/s";
    const gradient="linear-gradient(to right,"+stops.map(([v,c])=>c+" "+(100*(v-low)/(high-low))+"%").join(",")+")";
    return {gradient,low:label(low),high:label(high)};
  };
}

export function dragPlot(svg,run,full){
  const start=full?0:run.steps/2;
  const values=run.trace.filter(s=>s.step>=start);
  const forces=values.map(s=>s.drag);
  const a=Math.min(...forces),b=Math.max(...forces),pad=Math.max(1e-8,(b-a)*.06);
  const lo=a-pad,hi=b+pad;
  const x=t=>58+486*(t-start)/(run.steps-start),y=f=>128-114*(f-lo)/(hi-lo);
  const shade=x(.75*run.steps);
  svg.replaceChildren();
  svg.setAttribute("viewBox","0 0 560 155");
  function add(tag,attrs,label){
    const el=document.createElementNS(svg.namespaceURI,tag);
    for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
    if(label!=null)el.textContent=label;
    svg.append(el);
  }
  add("rect",{x:shade,y:14,width:544-shade,height:114,fill:"#def2eb"});
  for(let i=0;i<5;i++){
    const f=lo+(hi-lo)*i/4;
    add("line",{x1:58,x2:544,y1:y(f),y2:y(f),stroke:"#dce4e1"});
    add("text",{x:52,y:y(f)+4,"text-anchor":"end"},Number(f.toPrecision(4)));
    add("text",{x:58+121.5*i,y:148,"text-anchor":"middle"},start+(run.steps-start)*i/4);
  }
  add("polyline",{points:values.map(s=>x(s.step)+","+y(s.drag)).join(" "),fill:"none",stroke:"#007b73","stroke-width":1.5});
  add("line",{x1:shade,x2:544,y1:y(run.drag),y2:y(run.drag),stroke:"#e44910","stroke-width":2});
}
