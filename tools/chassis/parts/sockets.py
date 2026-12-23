from junctions import *
if __name__=='__main__':
    rows=[]
    for h in [.125,.094,.078]:
        system=build(h,.29)
        for corner in ['FL','FR','RL','RR']:
            k=corner+'Uprightwheel'
            for width,out in [(.85,False),(.85,True),(.7,True),(1.05,True)]:
                rec=run(k,system,width,out)
                j=np.argmax(rec['max'])
                rows.append(dict(corner=corner,cells=rec['cells'],direction='outboard' if out else 'opposite',half_angle_rad=width,case=names[j],peak_MPa=round(float(rec['max'][j]),3),peak_disp_mm=round(float(max(rec['disp'])),6),residual=rec['residual']))
        table(OUT/'wheel-sensitivity.csv',rows)
        stamp('Wheel load sensitivity '+str(h)+' '+str(len(system[1])))
