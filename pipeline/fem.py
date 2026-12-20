"""Mesh a STEP solid, resolve physical regions geometrically and run CalculiX."""
from collections import defaultdict
import os
from pathlib import Path
import subprocess
import numpy as np
from intent import require


def execute(args, folder, log, timeout=300):
    with (folder/log).open("wb") as stream:
        result = subprocess.run([str(x) for x in args],cwd=folder,stdout=stream,
                                stderr=subprocess.STDOUT,timeout=timeout,env={**os.environ,"OMP_NUM_THREADS":"4"})
    if result.returncode:
        raise RuntimeError(f"{Path(args[0]).name} failed. See {folder/log}")


def mesh_data(path, height):
    lines = path.read_text().splitlines()
    start = lines.index("$Nodes")+2
    nodes = {}
    for line in lines[start:lines.index("$EndNodes")]:
        i,*p = line.split()
        nodes[int(i)] = np.array(list(map(float,p)))
    elements = []
    top = defaultdict(float)
    bottom = set()
    for line in lines[lines.index("$Elements")+2:lines.index("$EndElements")]:
        _,kind,tags,*values = map(int,line.split())
        index = values[tags:]
        if kind==4:
            elements.append(index)
        elif kind==2:
            a,b,c = (nodes[i] for i in index)
            if all(abs(p[2]-height)<1e-6 for p in (a,b,c)):
                area = np.linalg.norm(np.cross(b-a,c-a))/2
                for i in index:
                    top[i] += area/3
            if all(abs(p[2])<1e-6 for p in (a,b,c)):
                bottom.update(index)
    require(elements and top and bottom and not bottom.intersection(top),"Missing mesh regions")
    return nodes,elements,top,bottom


def deck(path, material, load, nodes, elements, top, bottom):
    with path.open("w",encoding="ascii") as f:
        f.write("*HEADING\nGauge axial check\n*NODE\n")
        for i,p in nodes.items():
            f.write(f"{i},{p[0]:.10g},{p[1]:.10g},{p[2]:.10g}\n")
        f.write("*ELEMENT,TYPE=C3D4,ELSET=ALL\n")
        for i,tet in enumerate(elements,1):
            f.write(f"{i},"+",".join(map(str,tet))+"\n")
        f.write("*MATERIAL,NAME=REF\n*ELASTIC\n")
        f.write(f"{material['E_MPa']},{material['nu']}\n*SOLID SECTION,ELSET=ALL,MATERIAL=REF\n")
        for name,ids in (("FIXED",bottom),("LOADED",top)):
            f.write(f"*NSET,NSET={name}\n")
            for i in sorted(ids):
                f.write(f"{i}\n")
        f.write("*BOUNDARY\nFIXED,1,3\n*STEP\n*STATIC\n*CLOAD\n")
        area = sum(top.values())
        for i,w in top.items():
            f.write(f"{i},3,{-load*w/area:.10g}\n")
        f.write("*NODE PRINT,NSET=LOADED\nU\n*NODE PRINT,NSET=FIXED\nRF\n*END STEP\n")


def check(folder, tools, spec, dims, spacing):
    folder.mkdir()
    execute([tools["gmsh"],".."+os.sep+"model.step","-3","-clmin",spacing,"-clmax",spacing,
             "-order",1,"-format","msh2","-o","mesh.msh","-nt",2],folder,"gmsh.log")
    require("Error   :" not in (folder/"gmsh.log").read_text(errors="replace"),"Gmsh reported errors")
    nodes,elements,top,bottom = mesh_data(folder/"mesh.msh", dims["H"])
    expected = np.pi*((dims["OD"]/2-dims["Rim"])**2-(dims["Bore"]/2)**2)
    require(abs(sum(top.values())/expected-1)<.035,"Loaded area differs from CAD by over 3.5%")
    load = spec["case"]["load_N"]
    deck(folder/"model.inp",spec["material"],load,nodes,elements,top,bottom)
    execute([tools["ccx"],"-i","model"],folder,"ccx.log")
    log = (folder/"ccx.log").read_text(errors="replace")
    require("Job finished" in log and "*ERROR" not in log,"CalculiX did not complete")
    u,rf = {},{}
    group = None
    for line in (folder/"model.dat").read_text().splitlines():
        if "for set LOADED" in line:
            group = u
        elif "for set FIXED" in line:
            group = rf
        else:
            fields = line.split()
            if group is not None and len(fields)==4 and fields[0].isdigit():
                group[int(fields[0])] = float(fields[-1])
    require(top.keys()==u.keys() and bottom==rf.keys(),"Missing forces or displacements")
    reaction = sum(rf.values())
    require(abs(reaction/load-1)<.001,"Support reaction out of balance")
    mean = -sum(top[i]*u[i] for i in top)/sum(top.values())
    require(np.isfinite(mean) and mean>0,"Invalid displacement")
    return dict(spacing_mm=spacing, nodes=len(nodes), tetrahedra=len(elements), reaction_N=reaction,
                loaded_area_mm2=float(sum(top.values())), displacement_mm=float(mean))
