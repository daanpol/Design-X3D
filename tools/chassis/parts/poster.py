"""Plot measured response only. Solid colours represent max element-centroid stress."""
from common import *
from PIL import Image,ImageDraw,ImageFont
def plate(name='FLUpper-arm-2.2-0.19'):
    raw=np.load(TEMP/(name+'.npz'));data=json.loads((TEMP/(name+'.json')).read_text())
    p=raw['points'];j=names.index(data['case']);vm=raw['vm'][:,j]
    palette=np.array([[41,65,123],[0,157,202],[57,210,177],[245,216,99],[255,125,43],[232,53,69]])
    im=Image.new('RGB',(2920,1536),'#0c151f');g=ImageDraw.Draw(im)
    def text(x,y,t,col='#edf4f7',size=19,b=False):
        g.text((2*x,2*y),t,font=ImageFont.truetype('C:/Windows/Fonts/'+('segoeuib' if b else 'segoeui')+'.ttf',2*size),fill=col)
    text(50,35,'DESIGN X3D   /   NA 01      +      INDIVIDUAL SOLIDS','#76e4cf',17,True)
    text(48,72,('Front left  /  '+('upper wishbone' if 'Upper' in name else 'steering upright')),size=38,b=True)
    text(50,138,'%s     •     %s cells     •     %.2f mm voxel pitch'%(data['case'],format(data['cells'],','),data['pitch']),'#acc0d2')
    g.line((1840,70,1840,1420),'#304150',2)
    a=np.array([.50,-.81,.95]);a/=np.linalg.norm(a);x=np.cross(a,[0,0,1]);x/=np.linalg.norm(x);y=np.cross(a,x)
    proj=p@np.stack([x,y,a]).T;length=np.ptp(proj[:,:2],axis=0)
    scale=min(805/length[0],447/length[1])
    pos=(proj[:,:2]-.5*(proj[:,:2].max(0)+proj[:,:2].min(0)))*scale+[462,414]
    hi=max(10,math.ceil(vm.max()/10)*10)
    r=data['pitch']*scale*1.35
    for i in np.argsort(proj[:,2]):
        u,v=2*pos[i];t=min(4.9999,float(vm[i]/hi*5));f=int(t);c=palette[f]*(1+f-t)+palette[f+1]*(t-f)
        g.rectangle((u-r,v-r,u+r,v+r),tuple(np.uint8(c)))
    for i in range(600):
        t=i/120;j=int(t);c=palette[j]*(1+j-t)+palette[j+1]*(t-j)
        g.line((105+i*2,1370,105+i*2,1396),tuple(np.uint8(c)),2)
    text(50,702,'0 MPa','#93aaba',16);text(577,702,'%s MPa'%hi,'#93aaba',16);text(690,682,'von Mises','#deebf3',21,True)
    text(967,42,'FRONT WHEEL JOINTS','#76e4cf',16,True)
    text(967,83,'The bearing footprint matters',size=28,b=True)
    text(967,142,'Peak stress on a 43,362-element hub model','#a3b7c8',17)
    rows=list(csv.DictReader((OUT/'wheel-sensitivity.csv').open()))
    for i,(w,tag) in enumerate([('0.7','Narrow contact'),('0.85','Central estimate'),('1.05','Wide contact')]):
        yy=210+i*134
        text(967,yy,tag,size=19,b=True)
        for jj,(c,col) in enumerate([('FL','#69d9ce'),('FR','#ff9b62')]):
            val=float(next(x['peak_MPa'] for x in rows if x['direction']=='outboard' and x['corner']==c and x['half_angle_rad']==w and x['cells']=='43362'))
            v=yy+39+jj*30
            text(967,v-4,c,col,16,True)
            g.rectangle((2016,v*2,2016+val*1.57,v*2+30),col)
            text(1325,v-6,'%.0f MPa'%val,col,17,True)
    g.line(((1008+225*.785)*2,392,(1008+225*.785)*2,1176),'#fafafa',2)
    text(966,607,'White line   /   225 MPa study threshold','#b8c6cf',17)
    text(966,658,'The hub is a spherical proxy. Bearing seats,','#b8c6cf',17)
    text(966,684,'preload and contact geometry are unresolved.','#b8c6cf',17)
    im.resize((1460,768),Image.Resampling.LANCZOS).save(OUT/'review.png')
if __name__=='__main__':plate()
