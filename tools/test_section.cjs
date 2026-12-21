const {chromium}=require("playwright");
const fs=require("node:fs"),assert=require("node:assert/strict");
(async()=>{
  const browser=await chromium.launch({channel:"chrome"});
  try{
    const p=await browser.newPage({viewport:{width:1080,height:640}});
    await p.goto("http://127.0.0.1:"+process.argv[2]+"/studio.html?new=1");
    await p.waitForSelector("#run:enabled");
    const result=await p.evaluate(async()=>{
      const {structureView}=await import("./structure-view.js"),{quadMesh}=await import("./wrap.mjs");
      const canvas=document.createElement("canvas");
      canvas.id="probe";
      document.body.replaceChildren(canvas);
      canvas.style="width:1080px;height:640px;display:block";
      const v=structureView(canvas,()=>{}),gl=canvas.getContext("webgl2");
      // A closed block in front of the source box, as can happen with positive outset.
      const cube={points:[[0,0,0],[1,0,0],[1,1,0],[0,1,0],[0,0,1],[1,0,1],[1,1,1],[0,1,1]].map(
        ([x,y,z])=>[.5*x+.2,.1*y-.14,.5*z+.3]),
        faces:[[0,3,2,1],[4,5,6,7],[0,1,5,4],[1,2,6,5],[2,3,7,6],[3,0,4,7]]};
      const g={dims:[1,1,1],origin:[0,0,0],h:1};
      const count=section=>{
        v.cut(section);
        const data=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
        let n=0;
        for(let i=3;i<data.length;i+=4)if(data[i])n++;
        return n;
      };
      v.surface(g,quadMesh(cube),false);
      const full=count(0),cut=count(.1),reset=count(0);
      v.surface(g,quadMesh(cube),false,null,1,null,false,cube.faces);
      return [full,cut,reset,count(0)];
    });
    console.log("Pixels outside original bounds at off, cut, reset, wire",result);
    assert.ok(result[0]>1000&&result[1]===0&&result[0]===result[2]&&result[3]===result[0]);
    if(!process.argv[3])return;
    const stem=".work/"+process.argv[3]+"-";
    await p.evaluate(()=>document.body.append(Object.assign(document.createElement("input"),{type:"file",multiple:true,id:"inputs19",hidden:true})));
    await p.setInputFiles("#inputs19",[stem+"wrapped.stl",stem+"cage.obj"]);
    await p.evaluate(async()=>{
      const {structureView}=await import("./structure-view.js"),{quadMesh,subdivide}=await import("./wrap.mjs");
      const {readStl}=await import("./mesh.js");
      const [stl,obj]=document.querySelector("#inputs19").files;
      const lines=(await obj.text()).split("\n");
      const cage={points:lines.filter(x=>x.startsWith("v ")).map(x=>x.split(" ").slice(1).map(Number)),
        faces:lines.filter(x=>x.startsWith("f ")).map(x=>x.split(" ").slice(1).map(i=>Number(i)-1))};
      const canvas=document.querySelector("#probe").cloneNode();
      document.querySelector("#probe").replaceWith(canvas);
      const view=structureView(canvas,()=>{}),g={dims:[48,12,26],origin:[0,0,0],h:2.5};
      const solid=readStl(await stl.arrayBuffer());
      window.inspectExample=(name)=>{
        const mesh=name==="cage"?quadMesh(cage):name==="limit"?quadMesh(subdivide(subdivide(cage))):solid;
        view.surface(g,mesh,false,null,1,null,false,name==="cage"?cage.faces:null);
        view.cut(name==="section" ? .5 : 0);
      };
    });
    for(const name of ["closed","section","cage","limit","reset"]){
      await p.evaluate(n=>window.inspectExample(n),name);
      await p.locator("#probe").screenshot({path:stem+name+"-view.png"});
    }
    assert.ok(fs.readFileSync(stem+"closed-view.png").equals(fs.readFileSync(stem+"reset-view.png")));
  }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
