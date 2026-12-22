"""Second half of the engineering report."""
from report import *
title(9,'MASS + RESERVE','Where the 67.5 kg comes from')
groups=[[k,f'{v[0]:.2f}',f'{v[1]:.2f}',f'{v[0]-v[1]:.2f}'] for k,v in a['buckets'].items()]
table(40,127,[168,112,110,101],[['Group','Steel kg','Print kg','Saved kg']]+groups+[['Total','202.18','134.68','67.51']],31)
item(560,147,410,'Joints change the answer','Member mass uses centreline length times annular area times density. The model omits union volumes, bosses, local flares, interfaces and join hardware. For budgeting I add 25% to printed mass and 12% to steel mass. These are assumptions.')
para(558,282,417,'That gives 168.3 versus 226.4 kg, saving 58.1 kg or 25.7%. Shared purchased hardware cancels in this comparison. Curb mass is unknown.',13.1)
sub(41,388,'Tolerance screen for the printed layout')
scenarios=[['Assumption','N·m/°','Frame mm','Arm / hub mm','Stress ratio']]
for v in a['scenarios']:
    scenarios.append([v['name'],f"{v['kt']:,.0f}",f"{v['frameMotion']:.3f}",f"{v['cornerMotion']:.3f}",f"{v['util']:.3f}"])
table(41,403,[220,140,175,219,192],scenarios,27)
para(41,573,935,'The combined sensitivity loses 16.2% of stiffness. It stays above the initial 7,000 N·m/° target, with only 0.006 mm spare against the 0.80 mm corner-motion screen. It misses the stricter nominal goals. No statistical reliability or manufacturing capability is inferred.',13.3)
end()
title(10,'PROCESS','A full print requires a joining strategy')
pic('exploded',40,125,554,351)
item(621,147,366,'Alloy allocation','The beam model assigns 125.30 kg to printed AlSi10Mg and 9.38 kg to 17-4 PH in the uprights. Steel is a conservative selection at the hub interfaces. Its necessity has not been demonstrated by bearing-contact analysis.',13.2)
item(621,326,366,'Machine envelope','The 275 active spans total 91.68 m. The longest is 1,142 mm. On a nominal 400 mm cube machine I assumed 350 mm of useful axial reach. 113 spans exceed that limit.',13.2)
item(40,510,943,'404 segments in a simple axial split','This figure divides each member independently and rounds up. It is an illustration of joining effort. Real modules require oriented nesting, accessible powder outlets, removable supports, heat treatment, machining datums, distortion control, fatigue-tested joints and electrical isolation between dissimilar metals. The exploded view illustrates assembly groups.',13.1)
end()
title(11,'BUDGET','A one-off rolling chassis in euros')
bud=a['cost']
rows=[['Item','Low','Central','High']]
rows+=[['Metal volume, cm³']+[f"{x['volume']:,.0f}" for x in bud],['Build rate per cm³']+[money(x['rate']) for x in bud],['Printed metal']+[money(x['print']) for x in bud]]
for src in [a['fixed'],a['bought']]:
    for k,v in src.items():rows.append([k]+[money(t) for t in v])
rows.append(['Rolling total']+[money(x['total']) for x in bud])
table(40,124,[183,98,105,110],rows,28,12.2)
item(558,144,423,'The build rate dominates','A supplier’s published laser powder bed fusion range of €3–15 per cm³ anchors the estimate. I used €6 centrally for both alloys, with printed-volume allowances of 15%, 25% and 40%. The rate is a sensitivity input. A complete chassis needs supplier quotes.',13.3)
item(558,335,423,'Scope and uncertainty','Fixtures, joining, machining, treatment, inspection, assembly and purchased hardware are planning allowances. Confirm inclusions with each supplier to avoid counting the same operations twice.',13.3)
para(558,491,417,'Excluded from all three scenarios are VAT, shipping, failed prints, engineering, test fixtures for certification, road approval, crash prototypes, drivetrain, exterior panels, seats, glazing, electronics and paint.',13.3)
para(40,555,481,'€6 per cm³ × 60,172 cm³ gives €361,032 before finishing and purchased equipment. Every €1 per cm³ change moves the budget by about €60,200.',13.3)
end()
title(12,'NEXT TESTS','Release status     /     concept only')
pic('rear',40,125,522,294)
item(590,142,398,'01   Measure the donor','Scan suspension pickup points, the rack, steering shaft, wheel offsets, joint travel and drivetrain mounts. Replace mirrored rear coordinates. Set actual ride height and tyre envelopes.',13.2)
item(590,303,398,'02   Detail one corner','Resolve bearing fits, fastener preload, service access and joining surfaces. Run converged local 3D solids with contact, then test a coupon and complete corner on a load fixture.',13.2)
item(40,465,449,'03   Validate the frame','Measure an instrumented torsion rig and correlate deflections and strain. Refit joint stiffness. Add bump, braking torque, pothole loads, fatigue, modal, nonlinear buckling, corrosion, crash, rollover and belt-anchor analyses.',13.2)
item(532,465,452,'04   Decide whether to print everything','Quote the full print and a variant with printed nodes and standard extrusions against the same targets. Have an automotive engineer review before fabrication or vehicle use. The images are visual studies and do not establish roadworthiness.',13.2)
end()
title(13,'METHODS','Assumptions, sources and run record')
table(40,124,[167,79,79,80,74],[['Idealization','E GPa','ν','g/cm³','MPa'],['Steel reference','205','0.30','7.85','225'],['AlSi10Mg','69','0.33','2.67','105'],['17-4 PH','195','0.29','7.75','225']],29)
para(41,296,473,'E, Poisson ratio, density and comparison stress are assumed isotropic inputs. The last column is a screening threshold. The cited material sheets illustrate process dependence. Obtain orientation-specific coupon data before structural use.',12.9)
sub(41,410,'Recorded wall time')
txt(41,451,f'{mins} min {secs:02d} s',30,ink,'B')
para(41,479,471,f'{t0:%H:%M:%S} to {t1:%H:%M:%S} CET, 22 December 2026. Includes overlapping solver and Blender jobs. Time is measured to the last logged checkpoint, excluding subsequent delivery and repository synchronization. It is neither CPU time nor a labour invoice.',12.8)
sub(547,142,'Source register    /    open a title')
refs=[
('01   Mazda • 1990 dimensions','https://www.miata.net/faq/First%2025%20Years/Pricing%20%26%20Specs%20-%20Model%20Year/Specifications/1990%20MX-5%20Miata%20Specifications.pdf'),
('02   Swenson • front suspension measurements','https://swenson-seven.com/suspension-1-miata-suspension/'),
('03   Design X3D • previous arm load assumptions','https://github.com/daanpol/Design-X3D/blob/main/docs/wishbone.md'),
('04   EOS • AlSi10Mg processing data','https://www.eos.info/05-datasheet-images/Assets_MDS_Metal/EOS_Aluminium_AlSi10Mg/Material_Datasheet_EOS_Aluminium_AlSi10Mg_EN.pdf'),
('05   EOS • 17-4 PH alloy','https://store.eos.info/products/eos-stainlesssteel-17-4ph'),
('06   EOS • M 400 series machine envelope','https://uk.eos.info/03_system-related-assets/system-related-contents/_pdf_system-data-sheets/eos_system_data_sheet_eos_m_400_en.pdf'),
('07   Rosswag • LPBF service cost range','https://www.rosswag-engineering.de/en/faqs/how-much-do-metal-3d-printing-components-cost/'),
('08   OpenSees • elastic Timoshenko beam','https://openseespydoc.readthedocs.io/en/latest/src/ElasticTimoshenkoBeam.html')]
for i,(label,url) in enumerate(refs):
    y=180+36*i
    txt(548,y,label,13.3,'#006B62','B')
    bk.p.linkURL(url,(547,bk.h-y-4,976,bk.h-y+14),relative=0)
    rect(547,y+10,431,.6,gray)
para(549,493,415,'The evidence folder includes member dimensions, case loads, section histories, motion samples, solver checks and cost scenarios. The movie combines earlier iterations, a dedicated clearance shot and a staged assembly. The editable scene holds the final geometry.',12.8)
end()
bk.close()
