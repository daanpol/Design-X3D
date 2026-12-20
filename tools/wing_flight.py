"""Quasi-steady operating points of one fixed-balance morphing wing. SI units."""
from dataclasses import dataclass
import numpy as np
from wing_cage import HALF, stations, lattice, viscous
from wing_prop import RHO, drive

G = 9.80665
EXTRA_KG = .025
# The outer rails rotate around their quarter-chord points for pitch trim.
TRIM = np.array([0., 0., .04, .30, .73, .94, 1.])
ZERO = np.zeros((2, 7))


@dataclass(frozen=True)
class Phase:
    key: str
    name: str
    speed: float
    bank: float = 0.
    climb: float = 0.
    power_off: bool = False


PHASES = (
    Phase("climb", "Climb", 9.25, climb=6.),
    Phase("cruise", "Cruise", 10.),
    Phase("turn", "Turn", 11., bank=35.),
    Phase("glide", "Glide", 9.5, power_off=True),
    Phase("approach", "Approach", 9., power_off=True),
)


def reshape(base, move, trim):
    """Vertical mm, additional washout degrees. Pins lock the entire section."""
    p = np.array(base["points"]).reshape(4, 7, 3)
    dz, twist = np.array(move, dtype=float)
    a = np.radians(twist + trim*TRIM)
    locked = set(i % 7 for i in base["pins"]) | {0, 1}
    dz[list(locked)] = a[list(locked)] = 0
    q = .75*p[0] + .25*p[3]
    x, z = (p-q)[:, :, 0], (p-q)[:, :, 2]
    p[:, :, 0] = q[:, 0] + x*np.cos(a) - z*np.sin(a)
    p[:, :, 2] = q[:, 2] + dz + z*np.cos(a) + x*np.sin(a)
    # Copy locked columns exactly, including floating point representation.
    p[:, list(locked), :] = np.array(base["points"]).reshape(4, 7, 3)[:, list(locked), :]
    return dict(base, points=p.reshape(-1, 3).tolist())


def evaluate(ref, base, phase, move, polar, curves, n=12, k=5, extra=EXTRA_KG):
    """Trim at a fixed CG. Return None if the point is outside the screening limits."""
    mass = base["mass"] + extra
    weight = mass*G
    v = phase.speed
    q = .5*RHO*v*v
    bank = np.radians(phase.bank)
    path = np.radians(phase.climb)
    y = HALF*np.sin(np.linspace(0, np.pi/2, n+1))
    dy = np.diff(y)
    ys = (y[1:]+y[:-1])/2
    foil = int(ref["params"][4])
    _, z0, _, _ = stations(ref, base["cage"], y)
    ds0 = np.hypot(dy, np.diff(z0))
    _, _, _, _, _, nose, _, _ = ref["params"]
    length = ref["mount"]+nose
    body = ref["body"]*(v/ref["v"])**2*(np.log10(length*ref["v"]/1.5e-5)/np.log10(length*v/1.5e-5))**2.58

    def residual(alpha, trim):
        doc = reshape(base["cage"], move, trim)
        pos, z, chord, angle = stations(ref, doc, y)
        ds = np.hypot(dy, np.diff(z))
        ch = (chord[1:]+chord[:-1])/2
        area = 2*(dy@ch)
        mac = (dy@(ch*ch))/(dy@ch)
        solve = lattice(ref, y, pos, z, chord, angle, area, mac, k, base["cg"])
        cl, _, cdi, cm, *loads = solve(alpha)
        local = np.asarray(loads)
        cd, confidence, err, re = viscous(polar, foil, (v*ch/1.5e-5)[None, :], local[:, None])
        profile = 2*q*(cd[0]@(ds*ch))
        induced = cdi*q*area
        other = q*(.00036+.0017*2*(ds@ch))
        drag = profile + induced + body + other
        gamma = -np.arcsin(np.clip(drag/weight, 0, 1)) if phase.power_off else path
        required = weight*np.cos(gamma)/np.cos(bank)
        thrust = 0. if phase.power_off else drag+weight*np.sin(gamma)
        lift = cl*q*area
        # Both residuals are dimensionless. The whole aircraft must trim
        # without relocating the battery or choosing a different speed.
        error = np.array([(lift-required)/(q*area), cm])
        return error, (doc, solve, angle, pos, z, ds, ch, mac, area, cl, local, profile,
                       induced, other, drag, gamma, thrust, lift, confidence[0], err[0], re)

    x = np.array([7., 0.])
    # Update the 2x2 sensitivity after each direct panel solve.
    jac = np.array([[.065, -.021], [-.006, .023]])
    for iteration in range(9):
        error, state = residual(*x)
        if np.max(abs(error)) < 2.e-5:
            break
        if iteration:
            jac += np.outer(error-last-jac@step, step)/(step@step)
        try:
            step = np.linalg.solve(jac, -error)
        except np.linalg.LinAlgError:
            return
        if not np.all(np.isfinite(step)) or np.linalg.norm(step)<1.e-10:
            return
        last = error
        x += step
        if x[0]<0 or x[0]>14 or abs(x[1])>9:
            return
    else:
        return
    alpha, trim = x
    (doc, solve, angle, pos, z, ds, ch, mac, area, cl, local, profile, induced, other,
     drag, gamma, thrust, lift, confidence, err, re) = state
    if not (3<=alpha<=10 and abs(trim)<=5 and min(local)>-.15 and max(local)<.88 and
            confidence>.80 and err<.002 and re.min()>0 and re.max()<23 and induced>0 and
            np.max(abs(np.diff(z)/dy))<=.58 and np.max(abs(np.diff(angle)/dy))<=.42 and
            np.max(abs(angle))<=.14 and abs(ds.sum()-ds0.sum())<=.012 and
            np.max(abs(ds/ds0-1))<.095):
        return
    plus = solve(alpha+.12)
    minus = solve(alpha-.12)
    slope = plus[0]-minus[0]
    if slope<=0:
        return
    sm = -(plus[3]-minus[3])/slope
    if not .04<=sm<=.17:
        return
    if phase.power_off:
        power, rpm = 2., 0.
    else:
        motor, ok = drive(curves, np.array([v]), np.array([thrust]))
        if not ok.item():
            return
        power, rpm = motor["power"].item(), motor["rpm"].item()
    per_metre = q*ch*local
    return dict(cage=doc, mass=mass, cg=base["cg"], pack=base["pack"], params=ref["params"],
                mount=ref["mount"], phase=phase.key, area=area, mac=mac, panelCount=2*n*k,
                alpha=alpha, trim=trim, sm=sm, v=v, path=np.degrees(gamma), bank=phase.bank,
                thrust=thrust, lift=lift, cl=cl, cm=error[1], residual=error[0],
                drag=drag, profile=profile, induced=induced, body=body, other=other,
                ld=lift/drag, power=power, rpm=rpm, vertical=v*np.sin(gamma),
                moment=per_metre@(dy*ys), y=ys.tolist(), load=per_metre.tolist(),
                tip=z[-1]*1000, arcChange=(ds.sum()-ds0.sum())*1000,
                confidence=confidence, movement=np.array(move).tolist())


def objective(phase, result):
    """Lower is better for each phase. Approach rewards steeper descent."""
    if phase.power_off:
        return result["ld"] if phase.key=="approach" else -result["ld"]
    if phase.key=="turn":
        return result["moment"]
    return result["power"]
