"""Print the study supplement and the full index from the viewer outputs."""
import sys
sys.path.insert(0,'tools/chassis')
from layout import *
from PIL import Image,ImageChops
from collections import Counter
out=O/'parts';work=T/'parts'
meta=json.loads((out/'results.js').read_text(encoding='utf-8').split('=',1)[1].strip().rstrip(';'))
cases=meta['cases'];rows=meta['rows'];by={r['id']:r for r in rows}
assert len(rows)==2464

def start(title,file):
    global bk,txt,rect,para,pic
    bk=Page(out/file)
    txt=bk.txt;rect=bk.rect;para=bk.para;pic=bk.photo
    bk.p.setTitle(title)
    bk.p.setSubject('NA 01 concept. Linear finite element models with assumed supports.')
def head(i,section,title,night=False):
    col=white if night else ink;dim=muted if night else low
    rect(0,0,1030,690,ink if night else paper)
    rect(40,28,7,17,red)
    txt(58,42,'NA / 01     •     '+section,12,dim,'M')
    txt(990,42,'DESIGN X3D   /   %02d'%i,12,dim,'M',True)
    txt(39,94,title,33,col,'B',bound=946)
    rect(40,643,950,1,dark if night else gray)
    txt(40,666,'MX-5 PACKAGE    /    LINEAR STUDY    /    CONCEPT ONLY',11,dim,'M')
    txt(990,666,'23 DEC 2026     •     AMSTERDAM',11,dim,'M',True)
def plot(k,x,y,w):
    pic(str((work/k).resolve()),x,y,w,w*.691,'contain')
def item(x,y,w,t,s,size=14):
    txt(x,y,t,18,ink,'B',bound=w);return para(x,y+24,w,s,size)
def tab(x,y,widths,values,h=27,s=13):
    for j,line in enumerate(values):
        rect(x,y,sum(widths),h,ink if not j else (white if j%2 else '#E4EAEB'))
        t=x
        for width,v in zip(widths,line):
            txt(t+9,y+.5*h+.35*s,v,s,ink if j else white,'S' if j else 'B',bound=width-13)
            t+=width
        y+=h
    return y
def peak(r):return max(r['peaks'])
def check(n):
    if n>651:raise ValueError(n)
def report():
    start('NA / 01   Individual part simulations','NA01-parts.pdf')
    head(1,'SIMULATION SUPPLEMENT','Where the chassis needs more work',True)
    pic('chassis',40,120,565,318)
    txt(633,146,'Every visible object has a result',21,white,'B')
    para(633,177,347,'The Blender assembly contains 2,407 visible vehicle objects. The study also solves 12 continuous suspension solids and 45 idealized running gear models.',15,muted)
    txt(634,307,'2,464',40,blue,'B');txt(635,331,'MODELS',12,muted,'M')
    txt(812,307,'11,721',40,blue,'B');txt(815,331,'CASE ROWS',12,muted,'M')
    para(634,365,348,'Only 486 models use forces from the chassis study. The other 1,978 model how individual pieces move on a test fixture.',14,white)
    for i,(tag,note) in enumerate([
        ('01   Wheel interfaces','All four depend strongly on how the bearing force enters the upright. The actual seats and bearings remain unspecified.'),
        ('02   Upper arms and wheels','Peak stress keeps changing on finer meshes. Use the results to locate regions for detailed modelling.'),
        ('03   Coilovers','The illustrated springs move too far for this linear analysis. Specify springs, dampers and bump stops before sizing.')]):
        x=40+324*i;txt(x,489,tag,17,blue,'B');para(x,518,288,note,14,white)
    bk.end()
    head(2,'CONTINUOUS SOLIDS','The front upper arms need finer local geometry')
    values=[['Part','Case','Peak','P99','Change']]
    for r in sorted([q for q in rows if q['type']=='Body'],key=lambda t:t['id']):
        j=r['govern']
        values.append([r['title'],cases[j],f"{peak(r):.1f}",f"{r['p99'][j]:.1f}",f"{r['change']:+.1f}%"])
    tab(40,123,[168,76,58,56,71],values,26,12.6)
    para(40,486,422,'Peak and P99 are von Mises stresses in MPa for the governing case. P99 is the value below which 99% of cells fall. Change compares the two finest grid maxima across all cases.',13.6)
    para(40,581,420,'A positive change means the finer grid raised the peak. The inspector also shows the change for each individual load.',13.6)
    plot('VFL-Upper',501,123,489)
    check(item(501,495,483,'The left bend under combined braking and turning','The 4.0, 3.0 and 2.2 mm grids gave peak stresses of 68.2, 80.0 and 89.9 MPa across the cases. The final 99th percentile is 43.2 MPa in the critical case. Resolve the junction radius, bushing bore and wall transition before changing the section.',14))
    bk.end()
    head(3,'BEARING LOAD PATH','Bearing contact changes the screening decision')
    plot('J123',40,120,400)
    para(40,422,403,'The front right socket in the inspector uses 17,872 tetrahedra. This spherical interface represents force transfer into the branches. There is no physical bearing race in this model.',13.7)
    values=[['Corner','Narrow','Central','Wide']]
    sens=list(csv.DictReader((out/'wheel-sensitivity.csv').open()))
    for corner in ['FL','FR','RL','RR']:
        values.append([corner]+['%.1f'%float(next(x['peak_MPa'] for x in sens if x['cells']=='43362' and x['corner']==corner and x['direction']=='outboard' and float(x['half_angle_rad'])==w)) for w in [.70,.85,1.05]])
    tab(473,120,[129,129,129,130],values,30,14)
    para(474,297,504,'Peak von Mises stress in MPa on 43,362 tetrahedra. The outboard force patch has a half-angle of 0.70, 0.85 or 1.05 radians. Each column takes the largest response across all loads.',14)
    item(474,397,506,'All four cross 225 MPa as the patch narrows','With narrow support, braking governs at the front. Under wider support, cornering takes over. The 225 MPa comparison is an assumed steel screening level. This sensitivity prevents a release decision.',14)
    rect(40,531,950,85,'#dfe9e8')
    para(57,558,916,'The complete right upright peaks at 135.2 MPa. Its force patch and continuous material differ from the socket test. Specify the race diameters, bore, preload, press fit and fillets, then rerun the joined assembly with contact.',15,ink)
    bk.end()
    head(4,'WHEEL   /   FRONT LEFT','Spoke 6b carries the highest local stress')
    plot('GFL-Wheel',40,120,493)
    item(40,498,482,'One connected wheel under a right turn','The wheel receives the road resultant and its moment through two lower bead patches. A restrained rear hub face provides the reactions. The 14 branches use assumed 12 mm depth. Lug holes and tyre flexibility remain unresolved.',13.8)
    tab(560,120,[109,121,99,101],[['Pitch','Elements','MPa','mm'],['5.0 mm','28,529','189.2','5.73'],['3.8 mm','65,036','240.9','6.14'],['3.0 mm','134,132','277.6','6.16']],30,13.7)
    para(561,270,423,'Maximum displacement changes little between the last two grids. Peak stress rises another 13.2% of the final result. Refinement is still needed at the spoke roots.',14)
    txt(560,381,'Peak by region   /   MPa',17,ink,'B')
    r=by['GFL-Wheel']['regions']
    for i,name in enumerate(['Spoke 6b','Spoke 6a','Spoke 7a','Hub','Barrel']):
        y=405+31*i;v=max(r[name]);txt(560,y+13,name,13,low)
        rect(649,y,265,14,gray);rect(649,y,v*.90,14,red if i==0 else '#378e88')
        txt(980,y+13,f'{v:.1f}',14,ink,'M',True)
    para(561,591,418,'The 704 region entries cover each corner, each road event, both branches of seven spokes, the hub and barrel.',13.3)
    bk.end()
    head(5,'RUNNING GEAR','The illustrated spring exceeds the linear range')
    plot('GFL-Coil',40,116,362);plot('GFL-Caliper',428,116,362)
    txt(805,155,'11.61 kN',27,ink,'B');txt(806,178,'COILOVER FORCE',12,low,'M')
    txt(805,237,'996 N·m',27,ink,'B');txt(806,260,'WHEEL TORQUE',12,low,'M')
    txt(805,320,'22.64 kN',27,ink,'B');txt(806,343,'PAD NORMAL TOTAL',12,low,'M')
    item(40,405,451,'Coil and rod tested separately','Under three times static vertical loading, assigning all coilover force to the illustrated wire gives 164 mm of motion in front. The stress readout is outside the valid range. In a separate test the rod carries the full demand. These are alternative assumptions.',13.8)
    item(521,405,458,'Mechanical brake load only','The caliper is a C section with two assumed mount pads. The disc has a solid friction band. The front braking case uses a 110 mm effective radius and a friction coefficient of 0.40. Neither thermal distortion nor hydraulic behaviour is simulated.',13.8)
    rect(40,559,950,64,'#dfe9e8')
    para(55,582,915,'The front rack sits 40 mm higher in the Blender model than in the analysis. Forces follow the analysis hardpoints. Resolve the offset and check steering travel before using either model for packaging.',14,ink)
    bk.end()
    head(6,'COVERAGE AND CHECKS','How to read the individual results')
    tab(40,121,[159,99,99,268,158,167],[['Family','Models','Rows','Idealization','Review mesh','Other flags'],
        ['Wishbones, uprights','12','144','Hollow branches, solid joints','2','-'],
        ['Frame and links','275','3,300','Flared H8 tubes','0','-'],
        ['Junctions','154','1,848','Spherical P1 solids','4','4 load patches'],
        ['Running gear','45','495','Assumed H8 sections','29','4 springs'],
        ['Fixture objects','1,978','5,934','1,251 tetrahedral, 727 skins','No second grid','18 large motions']],29,13)
    item(40,337,448,'What the cases cover','The structural series uses static, heave, braking, left and right turns, combined braking and cornering, four single-wheel bumps and frame twist. The 45 running gear models omit twist. Some case rows have zero applied force.',13.9)
    item(521,337,458,'How to read fixture movement','Each remaining object is held at one end and accelerated by 1 g along each world axis separately. Colours give displacement magnitude in mm with assumed materials. Many are visual details, such as grooves and trim. They have no service rating.',13.9)
    item(40,487,448,'Numerical checks','All 6,600 member end records match the parent frame calculation. A straight annulus recovered axial stress, torsional stress and axial motion within 4.4% of elementary theory. A 10% grid flag is a local study rule.',13.9)
    item(521,487,458,'What remains open','The results omit fatigue, impact, crash, rollover, joint slip, material scatter and print defects. Supplier drawings, measured interfaces, nonlinear contact and physical tests are needed for validation. Avoid summing overlapping models.',13.9)
    bk.end();bk.close()
if __name__=='__main__':report()
