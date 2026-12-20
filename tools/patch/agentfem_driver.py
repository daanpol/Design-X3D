"""Run inside an AgentFEM environment. Plane strain is exact here because nu = 0."""
from agentfem import constitutive, fields, mesh, models, studies, units

from patch_test import DEPTH, LENGTH, YOUNG, inputs, publish


def solve(width, load):
    length_m = LENGTH / 1000
    domain = mesh.rectangle((0., 0.), (length_m, width / 1000), (12, 4))
    formulation = studies.static_solid(dimension=2, assumption="plane_strain")
    model = models.create(study=formulation, mesh=domain, name="patch", units=units.si())
    u = model.field(fields.displacement(domain, degree=1))
    model.material(constitutive.isotropic_elastic(young=YOUNG * 1e6, poisson=0., density=2700.))
    model.clamp(u, on=mesh.face(domain, axis="x", value=0., name="support", tag=1))
    traction = load * 1e6 / (width * DEPTH)
    model.traction((traction, 0.), on=mesh.face(domain, axis="x", value=length_m, name="end", tag=2))
    model.check()
    result = model.step(target=u, name="traction", output="fields.xdmf").solve_result()
    if result.status != "completed":
        raise RuntimeError(result.status)
    result.add_dof_statistics(u, prefix="u", unit="m")
    result.write_manifest("simulation.json")
    return float(result.quantities["u_max_abs"].value) * 1000


if __name__ == "__main__":
    width, load = inputs()
    publish(width, load, solve(width, load))
