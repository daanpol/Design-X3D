"""Projected, depth-sorted linework for review of the actual analysis mesh."""
from model import *
from PIL import Image,ImageDraw,ImageFont
import json
W,H=1440,820
def draw(data=None):
    im=Image.new("RGB",(W*2,H*2),"#101722");ctx=ImageDraw.Draw(im)
    def pt(x,y):return round(x*2),round(y*2)
    def label(x,y,t,col='#eef4f7',size=17,b=False):
        font=ImageFont.truetype('C:/Windows/Fonts/'+('segoeuib' if b else 'segoeui')+'.ttf',size*2)
        ctx.text(pt(x,y),t,col,font=font)
    def uv(p):
        x,y,z=p
        return pt(720+(-.78*x+.626*y)*.332,441+(.626*x+.78*y)*.157-(z-415)*.295)
    label(52,26,'DESIGN X3D     /     MX–5     +     01    STRUCTURAL STUDY','#71e0cb',16,True)
    label(50,56,'Member stress envelope' if data else 'Four corners, one frame',size=38,b=True)
    label(1060,46,'NA  /  2,266 mm wheelbase',size=21,b=True)
    label(1060,81,'Front 1,410 mm    •    Rear 1,428 mm','#a1b4c7')
    for y in range(-1000,1001,250):
        ctx.line([uv((-1950,y,0)),uv((1950,y,0))],'#24303b',2)
    for x in range(-1750,1751,250):ctx.line([uv((x,-1000,0)),uv((x,1000,0))],'#24303b',2)
    for c in corners:
        p=corners[c]['wheel']
        ctx.line([uv(np.array(p)+[270*np.cos(t),0,265*np.sin(t)]) for t in np.linspace(0,2*np.pi,100)],'#496278',4)
    for i in sorted(range(len(edges)),key=lambda i:(P[edges[i][0]]+P[edges[i][1]])@[.626,.78,.62]):
        a,b,g=edges[i];u,v=uv(P[a]),uv(P[b])
        col='#b1c9df' if parts[a]=='Frame' else '#ffae60'
        if g in ['Rocker','Keel','Main hoop','Tower legs']:col='#50e6c6'
        w=7
        if data:
            if data['D'][i]==0:continue
            w=round(data['D'][i]*.175)
            col=['#487590','#57ccd1','#f0cd68','#ff8542','#fc4662'][min(4,int(data['stress'][i]/22))]
        ctx.line([u,v],'#0c1824',w+3);ctx.line([u,v],col,w)
        for x,y in (u,v):ctx.ellipse([x-5,y-5,x+5,y+5],fill='#ffffff')
    label(51,753,'11 road events   +   1 kN m twist' if data else f'{len(P)} nodes    /    {len(edges)} candidate members    /    12 load cases',size=19,b=True)
    for i,(t,col) in enumerate(zip(['0','22','44','66','88+ MPa'] if data else ['Frame','Primary rails','Suspension'],['#487590','#57ccd1','#f0cd68','#ff8542','#fc4662'] if data else ['#b1c9df','#50e6c6','#ffae60'])):
        label(868+i*(105 if data else 170),753,'●  '+t,col,18,True)
    im.resize((W,H),Image.Resampling.LANCZOS).save(OUT/('stress.png' if data else 'mesh.png'))
draw()
if (OUT/'study.json').exists():draw(json.loads((OUT/'study.json').read_text())['best'])
