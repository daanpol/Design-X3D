"""Engineering record. Use bundled ReportLab and Segoe UI on Windows."""
from layout import *
from datetime import datetime
import math
clock=list(csv.reader((T/'time.csv').open()))
t0=datetime.fromisoformat(clock[0][0]);t1=datetime.fromisoformat(clock[-1][0])
duration=round((t1-t0).total_seconds())
mins,secs=divmod(duration,60)
bk=Page(O/'NA01-report.pdf')
rect=bk.rect;txt=bk.txt;para=bk.para;pic=bk.photo
def title(n,tag,heading,night=False):
    col=white if night else ink
    rect(0,0,1030,690,ink if night else paper)
    rect(39,30,7,16,red);txt(57,44,'NA / 01     •     '+tag,12,muted if night else low,'M')
    txt(990,44,f'DESIGN X3D     /     {n:02d}',12,muted if night else low,'M',True)
    txt(39,97,heading,35,col,'B',bound=948)
    rect(40,644,950,1,dark if night else gray)
    txt(40,668,'MX-5 PACKAGE    /    DESIGN STUDY    /    CONCEPT ONLY',11,muted if night else low,'M')
    txt(990,668,'22 DEC 2026     •     AMSTERDAM',11,muted if night else low,'M',True)
def sub(x,y,text):txt(x,y,text,17,ink,'B')
def item(x,y,w,h,t,s=13.7):
    sub(x,y,h);return para(x,y+24,w,t,s)
def table(x,y,widths,rows,row=27,font=12.4):
    for j,line in enumerate(rows):
        rect(x,y,sum(widths),row,ink if not j else (white if j%2 else '#E4EAEB'))
        left=x
        for i,t in enumerate(line):
            width=widths[i]
            txt(left+width-10 if i else left+10,y+.5*row+.34*font,t,font,white if not j else ink,'B' if not j else 'S',i>0,width-18)
            left+=width
        y+=row
    return y
def metric(x,y,s,v,col=ink):
    txt(x,y,s,12,low if col==ink else muted,'M');txt(x,y+42,v,31,col,'B')
def note(x,y,w,t):rect(x,y,4,36,red);para(x+15,y+13,w-15,t,13,ink,18,'B')
def money(n):return f'€{round(n):,}'
def end():bk.end()
rect(0,0,1030,690,ink);pic('hero',0,0,1030,491)
rect(0,491,1030,199,ink);rect(42,521,8,57,red)
txt(64,555,'NA / 01',42,white,'B');txt(248,553,'Printed roadster chassis',32,white,'L')
txt(65,582,'MX-5 DIMENSIONS    /    FRAME OPTIMIZATION    /    BLENDER ASSEMBLY',13,blue,'M')
txt(65,636,'Design X3D     •     22 December 2026     •     Concept study',15,white)
txt(988,636,'ENGINEERING REVIEW     /     01',12,muted,'M',True)
end()
title(2,'DECISION','A lighter frame with an expensive production route')
metric(41,143,'STRUCTURAL SAVING','67.5 kg');metric(333,143,'RELATIVE TO OPTIMIZED STEEL','33.4%');metric(684,143,'ONE-OFF ROLLING CHASSIS','€418k')
pic('chassis',40,213,534,305)
item(603,231,383,'What the comparison means','The two designs use the same wheelbase, suspension points, load model and final screening limits. A steel spaceframe weighs 202.2 kg in the model. The printed design weighs 134.7 kg. Neither number is the weight of a factory Mazda shell.')
item(603,394,383,'What to take forward','Preserve the revised arm paths and tower layout for a test fixture. Before ordering metal, measure donor pickup points and obtain quotes on one corner. A complete printed vehicle is premature.')
note(40,564,930,'The central estimate allows for joints and finishing. It covers a rolling structure with wheels and purchased running gear. The cabin, body panels and drivetrain in the renders are outside that budget.')
end()
title(3,'ARCHITECTURE','The package fixes the wheels and suspension')
pic('mesh',40,124,566,322)
item(633,146,349,'Reference dimensions','1990 NA MX-5 wheelbase 2,266 mm. Front track 1,410 mm. Rear track 1,428 mm. The assumed loaded tyre radius is 265 mm. The earlier arm study supplied the front corner coordinates.')
item(633,333,349,'New geometry','The rear mirrors the front fore-aft around its axle with the wider track. Its tie link acts as a toe link. The rear pivots, towers, body and occupants have no scanned donor geometry.')
item(41,495,447,'Custom structure','Two cradles, cabin rails, floor, tunnel, main hoop, tower bridges and eight arms use hollow AlSi10Mg sections. Four upright networks use 17-4 PH steel. The open-top hoop has no rollover rating.',13.1)
item(530,495,451,'Purchased interfaces','Rack and column, dampers, springs, brakes, hubs, bearings, joints, anti-roll hardware, fasteners, tyres and wheels are purchased allowances. No catalog fit or brake sizing is implied.',13.1)
end()
title(4,'LOADS','From tyre forces to a balanced chassis')
item(40,145,440,'Eleven road events','The design mass stays at 1,080 kg with 51% front share. CG height is 460 mm. Front brake share is 71%. Front roll transfer share is 55%. The anti-roll bar takes 28% of the transfer moment. These inputs are estimates from the earlier project.')
item(40,305,440,'Independent corner equilibrium','At each corner, forces and moments balance at the upright and lower arm. The lower pivots share longitudinal thrust equally. The spring and anti-roll link act on the lower arm. The chassis receives the opposing forces at the mounts.')
item(40,468,440,'Inertia relief approximation','The minimum-norm force pattern across 24 frame locations cancels the net force and moment. One reference node removes rigid modes in each balanced body. Fitted rigid motion is subtracted before comparing deformation.')
table(510,130,[205,125,150],[['Event','Demand','Where'],['Static','1 g normal','All wheels'],['Heave','3 × static','All wheels'],['Hard braking','1.00 g','71 / 29 split'],['Turns × 2','±1.00 g','Left and right'],['Trail × 2','0.60 / ±0.65 g','Brake / turn'],['Bumps × 4','2.5 × static','One wheel'],['Twist','1,000 N·m','Tower couples']],32,12.7)
sub(510,425,'How to read the test')
para(510,451,469,'The single-wheel bump adds 700 N at the bar link. Twist applies equal and opposite axle couples, with no tyre forces. Torsional stiffness uses relative tower roll in degrees. The peaks do not describe an impact pulse, kerb strike, fatigue spectrum or crash.',13.6)
note(510,565,460,'The 12 cases are engineering assumptions. They do not represent a Mazda qualification procedure.')
end()
title(5,'EVOLUTION','The lighter proposals exposed three problems')
table(40,132,[307,143,134,193,172],[['Iteration','Tested','AM kg','AM N·m/°','Decision'],['01   Slender beam model','3,470','112.0','6,439¹','Revise shear'],['02   Shear included','3,170','115.9','7,003','Add margin'],['03   More reserve','3,604','123.1','7,720','Reroute joints'],['04   New tower path','3,945','123.6','7,714','Clear spring'],['05   Tighter limits','3,514','133.2','8,502','Remove crossing'],['06   Connected cradle','3,580','132.0','8,507','Check droop'],['07   Narrower upper arms','145','134.7','8,507','Retain for study']],29,13)
para(41,389,945,'¹ The initial slender-beam calculation gave 7,006 N·m/°. OpenSees reduced that to 6,439 when shear flexibility was enabled. Counts are evaluated settings per pass across both materials. Some repeat across passes.',12.4)
item(40,464,448,'How the search works','A deterministic search varies tube diameter, wall and selected brace families. It starts with large sections, removes mass where feasible, then trades stiffness between groups. All hardpoints stay fixed. A local search can miss a better combination.',13.5)
item(532,464,452,'What changed','Shear flexibility became part of the primary model. Duplicate floor rails were removed. The towers gained inboard cantilevers, the upper arms gained bends and one crossing brace per corner was removed. The final change trades mass for clearance.',13.5)
end()
title(6,'SOLVER CHECK','Two solvers agree on the idealized frame')
pic('heat',40,123,527,293)
table(583,123,[202,101,103],[['Metric','Steel','Printed'],['Members, kg','202.18','134.68'],['Direct, N·m/°','8,513.2','8,507.2'],['OpenSees, N·m/°','8,513.2','8,507.2'],['Max stress, MPa','194.86','184.17'],['Frame motion, mm','2.872','2.934'],['Corner motion, mm','0.601','0.701'],['Max Euler ratio','0.093','0.033']],35,12.6)
for i,(c0,l) in enumerate(zip(['#135891','#0DA6BB','#E6B03B','#FD6125','#EF304A'],['0–22','22–44','44–66','66–88','88+ MPa'])):
    rect(42+i*103,432,13,13,c0);txt(61+i*103,443,l,11.3,low,'M')
item(40,487,453,'Model agreement','SciPy solves the 3D Timoshenko system. OpenSees independently assembles the same members, loads and gauges. Maximum disagreement across both materials is below 0.00001 MPa on the member stress screen.',13.1)
item(529,487,458,'What remains unknown','The 13 free bodies share load transfers by equilibrium. The check omits suspension compliance feedback, local 3D stress, insert contact, welds and joint stiffness. Agreement verifies the calculation under shared assumptions.',13.1)
end()
title(7,'LOAD ENVELOPE','Braking governs the aluminium arm screen')
rows=[['Case','Peak MPa','Max ratio','Frame mm','Governing family']]
for j,n in enumerate(d['cases']):rows.append([n,f"{am['caseMax'][j]:.2f}",f"{am['caseUtil'][j]:.3f}",f"{am['motion'][0][j]:.3f}",am['governing'][j][-1]])
table(40,125,[116,83,86,87,135],rows,29,12)
item(580,144,405,'Read stress within each material','Absolute stress peaks in a steel front upright in cornering. Hard braking produces the largest fraction of the material screen, about 90.6 MPa in an aluminium lower arm against 105 MPa. The steel screen is 225 MPa. These are chosen comparison values.')
item(580,334,405,'Final selection gates','Torsional stiffness at least 8,500 N·m/°. Maximum frame and corner motion 2.95 and 0.80 mm. Stress ratio at most 0.875. Nominal Euler compression ratio at most 0.275. The hoop and end structures have no crash cases.')
para(42,545,940,'Stress combines conservative axial plus bending magnitude with torsion and twice mean transverse shear. Peak stress and peak ratio may occur on different members. Euler screening assumes pin-ended lengths. No local or nonlinear buckling analysis was performed.',13.5)
end()
title(8,'KINEMATICS','A static fit concealed a collision at full droop')
pic('corner-wide' if (O/'corner-wide.png').exists() else 'corner',40,125,422,287)
sub(488,146,'A 98 mm spring envelope')
para(488,171,493,'The first upper arm cleared the spring at ride height. At droop the nominal tubes overlapped it by 2.7 mm. A search of 145 alternatives retained 25 under the clearance and stress limits. The selected 46 × 6.25 mm section adds 2.66 kg across four arms.',13.5)
table(487,276,[212,128,160],[['Upper wishbone','Before','After'],['OD × wall, mm','62 × 2.25','46 × 6.25'],['Static gap, mm','3.39','11.39'],['Minimum gap, mm','−2.70','5.30'],['Flagged poses','44 / 204','0 / 204']],28,12.4)
# Measured clearance over travel, front left at -15 mm rack.
rows=[]
for file in ('motion-before.csv','motion.csv'):
    rows.append([(float(z[1]),float(z[-1])) for z in list(csv.reader((O/file).open()))[1:] if z[0]=='FL' and float(z[2])==-15])
def yy(v):return 577-5.8*v
for y in [0,5,10,15]:
    rect(76,yy(y),372,1,gray);txt(65,yy(y)+3,y,10,low,'M',True)
for row,col in zip(rows,[red,'#087B73']):
    bk.p.setStrokeColor(HexColor(col));bk.p.setLineWidth(2.4)
    for (x,y),(u,v) in zip(row,row[1:]):bk.p.line(262+4.65*x,bk.h-yy(y),262+4.65*u,bk.h-yy(v))
txt(48,458,'GAP  /  mm',11,low,'M');txt(297,458,'BEFORE',12,red,'B');txt(388,458,'AFTER',12,'#087B73','B')
txt(70,616,'−40            WHEEL STROKE  /  mm            +40',12,low,'M')
para(488,465,489,'Rigid links were solved at 17 wheel heights from −40 to +40 mm. Front rack travel used five positions between ±30 mm. Rear toe links stayed fixed. The plot follows the left front at −15 mm rack travel.',13.2)
para(488,559,488,'Only upper tubes versus the assumed coil envelope were checked throughout motion. Check tyre sweep, steering boots, fasteners, actual coils, tolerances and joint angles on measured CAD.',13.2)
end()
