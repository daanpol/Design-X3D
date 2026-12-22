"""Shared publication styles. All data and pictures come from the analysis and Blender."""
from reportlab.pdfgen import canvas
from reportlab.pdfbase import pdfmetrics as fm
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import simpleSplit, ImageReader
from pathlib import Path
import json,csv,datetime
O=Path('docs/chassis');T=Path('.work/chassis')
d=json.loads((O/'study.json').read_text());a=json.loads((O/'audit.json').read_text())
ref=d['ref'];am=d['best'];c=a['cost'][1]
for n,face in [('S','segoeui'),('B','segoeuib'),('L','segoeuil'),('M','consola')]:
    fm.registerFont(TTFont(n,'C:/Windows/Fonts/'+face+'.ttf'))
ink='#101820';dark='#17232C';white='#FFFFFF';muted='#9FB1C0';red='#FF673A';low='#495E6D';blue='#97EFE0';paper='#F2F4F4';gray='#D8E0E2'
class Page:
    def __init__(self,file,w=1030,h=690):
        self.h=h;self.w=w
        self.p=canvas.Canvas(str(file),pagesize=(w,h),pageCompression=1)
        self.p.setAuthor('Design X3D');self.p.setTitle('NA / 01    •    Printed roadster chassis')
        self.p.setSubject('Miata-package frame study, two solvers and a one-off cost model')
    def rect(self,x,y,w,h,col):
        self.p.setFillColor(HexColor(col));self.p.rect(x,self.h-y-h,w,h,fill=1,stroke=0)
    def txt(self,x,y,t,s=14,col=ink,font='S',right=False,bound=None):
        p=self.p;p.setFillColor(HexColor(col));p.setFont(font,s)
        width=fm.stringWidth(str(t),font,s)
        if bound is not None and width>bound+.5:print('over',str(t),width,bound)
        if x+(-width if right else width)>self.w+1 or y>self.h:print('outside',t)
        (p.drawRightString if right else p.drawString)(x,self.h-y,str(t))
    def para(self,x,y,w,t,s=14,col=low,leading=None,font='S'):
        for line in simpleSplit(t,font,s,w):
            self.txt(x,y,line,s,col,font);y+=leading or s*1.42
        return y
    def photo(self,name,x,y,w,h,fit='cover'):
        src=O/(name+'.png')
        rd=ImageReader(str(src));iw,ih=rd.getSize()
        ratio=(max if fit=='cover' else min)(w/iw,h/ih);W=iw*ratio;H=ih*ratio
        p=self.p;p.saveState();cp=p.beginPath();cp.rect(x,self.h-y-h,w,h);p.clipPath(cp,stroke=0)
        p.drawImage(str(src),x+(w-W)/2,self.h-y-h+(h-H)/2,W,H);p.restoreState()
    def end(self):self.p.showPage()
    def close(self):self.p.save()
if __name__=='__main__':
    b=Page(T/'board.pdf',1480,1090);rect=b.rect;txt=b.txt;photo=b.photo
    rect(0,0,1480,1090,ink)
    rect(36,38,10,49,red)
    txt(66,78,'NA / 01',44,white,'B');txt(258,76,'Printed roadster chassis',32,white,'L')
    txt(1441,55,'DESIGN X3D    /    MX-5 PACKAGE',18,blue,'M',True)
    txt(1441,80,'CONCEPT STUDY     •     22 DEC 2026',15,muted,'M',True)
    photo('hero',36,113,923,497)
    photo('chassis',971,113,473,258)
    photo('detail',971,383,473,227)
    for i,(pic,title,tag) in enumerate([('cell','Passenger cell + hoop','56.7 kg'),('cradle','Both ends + cradles','48.3 kg'),('links','Eight wishbones','20.3 kg'),('upright','Four steel uprights','9.4 kg')]):
        x=36+i*355
        photo(pic,x,623,343,204)
        rect(x,827,343,49,dark);txt(x+13,858,title,16,white,'B')
        txt(x+330,858,tag,16,blue,'M',True)
    for i,(s,v) in enumerate([('STEEL REFERENCE','202.2 kg'),('PRINTED STRUCTURE','134.7 kg'),('MEMBER SAVING','67.5 kg   /   33.4%'),('ROLLING CHASSIS','€418k')]):
        x=36+i*355
        txt(x+1,925,s,18,muted,'M')
        txt(x,977,v,37,red if i==2 else white,'B')
    rect(36,1004,1408,1,'#324653')
    txt(36,1036,'Mass labels cover structural groups only. Purchased components are shown for context. Steel uses the same package and load cases.',17,white)
    txt(36,1063,'One-off estimate excluding VAT, bodywork, drivetrain, engineering and validation. Allow €194k–€1.14m. Concept geometry only.',16,muted)
    b.close()
