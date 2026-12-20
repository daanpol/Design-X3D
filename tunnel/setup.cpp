// Design X3D setup for a local, altered build of Dr. Moritz Lehmann's FluidX3D.
// Replaces the example setup only. See the accompanying FluidX3D LICENSE.md.
#include "setup.hpp"
#include <fstream>
#include <iomanip>
#include <iostream>

namespace {
constexpr float inlet = 0.06f;

void fail_job(const char* reason) {
    std::cerr << "DX ERROR " << reason << std::endl;
    std::exit(2);
}

// The two planes are XZ then XY. Four floats per pixel, in lattice order.
// Negative speed marks solid cells. The remaining fields are dimensionless.
void write_planes(LBM& lbm, const string& folder, const uint n) {
    lbm.u.read_from_device();
    lbm.rho.read_from_device();
    std::ofstream out(folder+"planes.bin",std::ios::binary);
    for(uint plane=0;plane<2;plane++) for(uint j=0;j<n;j++) for(uint i=0;i<2*n;i++) {
        const ulong k=lbm.index(i,plane?j:n/2,plane?n/2:j);
        const float u=lbm.u.x[k]/inlet, v=lbm.u.y[k]/inlet, w=lbm.u.z[k]/inlet;
        const float cp=2.0f*(lbm.rho[k]-1.0f)/(3.0f*inlet*inlet);
        const bool solid=(lbm.flags[k]&TYPE_S)!=0;
        float fields[4]={solid?-1.0f:sqrtf(u*u+v*v+w*w),u,plane?v:w,cp};
        if(!std::isfinite(fields[0]) || !std::isfinite(cp) || fields[0]>8.f)
            fail_job("Unstable field. Try a finer grid or a lower speed.");
        out.write((const char*)fields,sizeof(fields));
    }
    out.close();
    if(!out)fail_job("Could not save field planes.");
}

void simulate(LBM& lbm, const string& folder, uint n, uint steps) {
    // All runs end on even time steps. Reinitialise every field, including F,
    // before voxelising another body into this same set of device buffers.
    lbm.reset();
    lbm.flags.reset(0);
    lbm.u.reset(0.f);
    lbm.rho.reset(1.f);
    lbm.F.reset(0.f);
    std::ifstream indices(folder+"mask.bin",std::ios::binary);
    if(!indices)fail_job("Missing PicoGK mask.");
    uint cell;
    while(indices.read((char*)&cell,sizeof(cell))) {
        if(cell>=lbm.get_N())fail_job("Invalid mask cell.");
        lbm.flags[cell]=TYPE_S;
    }
    ulong cells=0;
    uint area=0;
    for(uint z=0;z<n;z++)for(uint y=0;y<n;y++){
        bool hit=false;
        for(uint x=0;x<2*n;x++){
            const ulong k=lbm.index(x,y,z);
            if(lbm.flags[k]&TYPE_S){
                hit=true;
                cells++;
            } else {
                if(x==0 || x==2*n-1 || y==0 || y==n-1 || z==0 || z==n-1)lbm.flags[k]=TYPE_E;
                // At n=256 the vehicle's wheel gaps can be one fluid cell wide.
                // Start air around the mask at rest to avoid impulsively exciting
                // an alternating bounce-back mode. Keep the inlet unchanged.
                if(n!=256 || x<n/4 || x>n || y<n/4 || y>=3*n/4 || z<n/4 || z>=3*n/4)
                    lbm.u.x[k]=inlet;
            }
        }
        area+=hit?1:0;
    }
    if(cells<64 || area<12)fail_job("Too few solid cells. Use a finer grid or a thicker part.");
    lbm.run(0,steps);
    std::cerr << "DX BODY " << cells << " " << area << std::endl;
    const uint stride=n/8;
    double odd_sum=0.,even_sum=0.;
    for(uint step=stride; step<=steps; step+=stride) {
        float3 prior;
        if(n==256) {
            lbm.run(stride-1,steps);
            prior=lbm.object_force();
            lbm.run(1,steps);
        } else lbm.run(stride,steps);
        // Refresh the time-indexed cache on every job, even at identical durations.
        if(step==stride)lbm.update_fields();
        float3 force=lbm.object_force();
        if(n==256) {
            if(step>steps*3/4){odd_sum+=prior.x;even_sum+=force.x;}
            force=(prior+force)*0.5f;
        }
        if(!std::isfinite(force.x+force.y+force.z))fail_job("Non-finite boundary force.");
        std::cerr << "DX SAMPLE " << step << " " << force.x << " " << force.y << " " << force.z << std::endl;
    }
    if(n==256) {
        const double gap=2.*std::abs(odd_sum-even_sum)/std::max(1.e-12,std::abs(odd_sum+even_sum));
        if(!std::isfinite(gap)||gap>.1) fail_job("Unresolved odd/even drag oscillation. Check narrow gaps.");
        std::ofstream out(folder+"sampling.json");
        out << "{\"method\":\"rest-paired-v1\",\"parity_gap_pct\":" << 100.*gap << "}";
    }
    write_planes(lbm,folder,n);
    std::cerr << "DX DONE" << std::endl;
}
}

void main_setup() {
    std::cerr << std::setprecision(9);
    uint n;
    float nu;
    if(!(std::cin>>n>>nu) || (n!=128 && n!=192 && n!=256) || !(nu>0 && nu<.2f))
        fail_job("Invalid lattice configuration.");
    LBM lbm(2*n,n,n,nu);
    const auto& device=lbm.lbm_domain[0]->get_device().info;
    if(!device.is_gpu)fail_job("An OpenCL GPU is required.");
    std::cerr << "DX READY " << device.memory_used << " " << device.name << std::endl;
    string id;
    uint steps;
    while(std::cin>>id>>steps) {
        if(id.size()!=32 || id.find_first_not_of("0123456789abcdef")!=string::npos ||
           steps<32*n || steps>128*n || steps%(n/2)!=0)
            fail_job("Invalid simulation request.");
        simulate(lbm,"out/tunnel/"+id+"/",n,steps);
    }
}
