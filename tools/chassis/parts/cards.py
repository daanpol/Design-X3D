"""One searchable screenshot for each model, taken from atlas.cjs."""
from report_parts import *
from math import ceil
import numpy as np
from pypdf import PdfReader
g=[('Body','Complete suspension solids'),('Member','Hollow members'),('Joint','Junctions'),('Gear','Running gear proxies'),('Fixture','Inertia tests')]
file=out/'NA01-screens.pdf'
b=Page(file,1100,1032)
b.p.setTitle('NA / 01    •    Individual component screenshots')
b.p.setSubject('2,464 local peak views. Independent scales and assumed loads.')
total=sum(ceil(sum(x['type']==k for x in rows)/16) for k,_ in g)
pg=0;bad=[];n=0
for k,title in g:
    items=sorted([x for x in rows if x['type']==k],key=lambda q:q['id'])
    for start in range(0,len(items),16):
        pg+=1
        if start==0:
            b.p.bookmarkPage(k);b.p.addOutlineEntry(title,k)
        b.rect(0,0,1100,1032,ink)
        b.rect(27,25,7,23,red);b.txt(47,45,'NA / 01     '+title,23,white,'B')
        b.txt(1074,44,'DESIGN X3D   /   %03d OF %03d'%(pg,total),13,blue,'M',True)
        cap={'Gear':'Idealized sections and supports. The springs exceed the linear range.','Fixture':'Three 1 g self-loads per object. Assumed stiffness and attachment. Displacement only.','Joint':'Spherical interfaces under distributed loads. Bearing footprints remain unresolved.'}.get(k,'Linear elastic stress under the chassis cases. Local stress peaks can depend on mesh size.')
        b.txt(27,73,cap,14,muted)
        for i,col in enumerate(['#4565ac','#05b5e5','#58e0ba','#f5d862','#ff7c2d','#f83350']):b.rect(825+i*27,62,27,10,col)
        b.txt(814,72,'0',12,white,'M',True);b.txt(998,72,'own peak',12,white,'M')
        for n0,row in enumerate(items[start:start+16]):
            n+=1
            id=row['id'];x=27+(n0%4)*265;y=98+n0//4*220
            src=work/'cards'/(id+'.jpg')
            u=np.array(Image.open(src),dtype='i2')
            if np.count_nonzero(np.max(abs(u-u[0,0]),2)>30)<10:bad.append(id)
            b.p.drawImage(str(src),x,b.h-y-154,250,154)
            b.rect(x,y+154,250,57,'#1b2b39')
            b.txt(x+8,y+171,id,11.3,blue,'M')
            status=row['status']
            b.txt(x+242,y+171,status,11.2,'#ffb088' if status.startswith(('Review','Over','Outside')) else muted,'M',True)
            s=row['title'];sz=min(12.1,233/fm.stringWidth(s,'B',1))
            b.txt(x+8,y+188,s,sz,white,'B',bound=234)
            j=row['govern']
            caption=('1 g  '+'XYZ'[j] if k=='Fixture' else cases[j])
            v=peak(row)
            value=(f'{v:.4g}' if v<1 else f'{v:,.2f}')+(' mm' if k=='Fixture' else ' MPa')
            b.txt(x+8,y+203,caption,11,muted,'M')
            b.txt(x+242,y+203,value,11.4,white,'M',True)
        b.txt(28,1005,'INDIVIDUAL SCALES    /    EACH IMAGE SHOWS THE GOVERNING CASE    /    CONCEPT ONLY',11.5,muted,'M')
        b.txt(1072,1005,'23 DEC 2026',12,muted,'M',True)
        b.end()
b.close()
print('Screens',n,'pages',pg,'blank',len(bad),bad[:20])
assert not bad and n==2464 and pg==total
doc=PdfReader(file)
assert len(doc.pages)==pg
text=''.join(p.extract_text() for p in doc.pages)
missing=[r['id'] for r in rows if r['id'] not in text]
print('Missing IDs',len(missing),missing[:5])
assert not missing
