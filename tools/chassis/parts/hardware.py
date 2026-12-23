"""Transmitted loads for bought-in modules. No vendor capacity or compatibility inferred."""
from common import *
def results():
    rows=[];strokes=list(csv.DictReader((OUT.parent/'motion.csv').open()))
    for c in st.corners:
        lengths=[float(a['eye distance mm']) for a in strokes if a['corner']==c]
        for j,case in enumerate(names[:-1]):
            r=d['roads'][j][c];fx,fy,fz=r['road']
            f=F[j];S=np.linalg.norm(r['spring'])
            # Front tie and rear toe links, using the force at the inner joint.
            tie=f[index[c+'rack'],:3];link=f[index[c+'bar'],:3]
            wheel=f[index[c+'Uprightwheel']]
            torque=abs(fx)*.265
            # Geometry on the rendered helix. The dynamic damper share is unknown.
            Dw=13.2;Dm=84.;coils=245./32;G=79000.;C=Dm/Dw
            K=(4*C-1)/(4*C-4)+.615/C
            rate=G*Dw**4/(8*Dm**3*coils)
            rows.append(dict(corner=c,case=case,vertical_N=fz,longitudinal_N=fx,lateral_N=fy,
                contact_resultant_N=np.linalg.norm(r['road']),lateral_hub_force_N=abs(fy),
                bearing_radial_N=np.hypot(fx,fz),overturning_Nm=abs(wheel[3])*.001,
                wheel_torque_Nm=torque,disc_tangential_N=torque/.110,
                total_pad_normal_at_mu_040_N=torque/.110/.40,
                tyre_mu_required=np.hypot(fx,fy)/fz,
                tie_or_toe_force_N=np.linalg.norm(tie),tie_stress_20mm_MPa=np.linalg.norm(tie)/(np.pi*10**2),
                rack_or_toe_signed_Y_N=tie[1],bar_vertical_N=abs(link[2]),bar_bracket_moment_Nm=np.linalg.norm(f[index[c+'bar'],3:])/1000,
                coilover_N=S,illustrative_spring_Nmm=rate,spring_only_shear_MPa=K*8*S*Dm/(np.pi*Dw**3),
                spring_only_compression_mm=S/rate,eye_min_mm=min(lengths),eye_max_mm=max(lengths),
                upper_ball_N=np.linalg.norm(f[index[c+'Uprightupper'],:3]),lower_ball_N=np.linalg.norm(r['ball']),
                lower_first_pivot_N=np.linalg.norm(f[index[c+'Lower armfront'],:3]),
                lower_second_pivot_N=np.linalg.norm(f[index[c+'Lower armrear'],:3])))
    racks=[dict(case=case,rack_net_transverse_N=sum(x['rack_or_toe_signed_Y_N'] for x in rows if x['corner'][0]=='F' and x['case']==case))
           for case in names[:-1]]
    table(OUT/'hardware.csv',rows);table(OUT/'rack.csv',racks)
    print(max(racks,key=lambda x:abs(x['rack_net_transverse_N'])))
    print({k:round(max(r[k] for r in rows),2) for k in ['coilover_N','wheel_torque_Nm','total_pad_normal_at_mu_040_N','spring_only_shear_MPa','spring_only_compression_mm','tie_or_toe_force_N']})
    return rows,racks
if __name__=='__main__':results()
