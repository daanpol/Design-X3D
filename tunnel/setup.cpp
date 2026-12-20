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
        const bool solid=(lbm.flags[k]&(TYPE_S|TYPE_E))==TYPE_S;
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
    uint cell,low=n;
    const bool road=std::ifstream(folder+"road.txt").good();
    #ifndef MOVING_BOUNDARIES
    if(road)fail_job("Rebuild the worker with MOVING_BOUNDARIES.");
    #endif
    while(indices.read((char*)&cell,sizeof(cell))) {
        if(cell>=lbm.get_N())fail_job("Invalid mask cell.");
        lbm.flags[cell]=TYPE_S;
        low=std::min(low,cell/(2*n*n));
    }
    if(road && (low<2 || low>=n/2))fail_job("Invalid contact plane.");
    ulong cells=0;
    uint area=0, contact=0;
    for(uint z=0;z<n;z++)for(uint y=0;y<n;y++){
        bool hit=false;
        for(uint x=0;x<2*n;x++){
            const ulong k=lbm.index(x,y,z);
            // In the vehicle frame the belt travels with the freestream.
            // The extra marker excludes the floor from object_force(TYPE_S).
            if(road && z<low) {
                lbm.flags[k]=TYPE_S|TYPE_X;
                if(z==low-1){
                    // A fixed tyre and a moving belt cannot share a lattice link.
                    // Exclude the contact patch and one-cell fluid wedges.
                    bool patch=false;
                    if(x>0 && x+1<2*n && y>0 && y+1<n){
                        for(uint i=x-1;i<=x+1;i++)for(uint j=y-1;j<=y+1;j++)
                            for(uint h=low;h<=low+1;h++)
                                if(lbm.flags[lbm.index(i,j,h)]==TYPE_S)patch=true;
                    }
                    if(patch)contact++;
                    else lbm.u.x[k]=inlet;
                }
                continue;
            }
            if(lbm.flags[k]&TYPE_S){
                hit=true;
                cells++;
            } else {
                if(x==0 || x==2*n-1 || y==0 || y==n-1 || z==0 || z==n-1)lbm.flags[k]=TYPE_E;
                // At n=256 the vehicle's wheel gaps can be one fluid cell wide.
                // Start air around the mask at rest to avoid impulsively exciting
                // an alternating bounce-back mode. Keep the inlet unchanged.
                if((n!=256&&!road) || x<n/4 || x>n || y<n/4 || y>=3*n/4 || z<n/4 || z>=3*n/4)
                    lbm.u.x[k]=inlet;
                if(road) {
                    // Taper the starting velocity to rest around the body.
                    const float dx=std::abs((x+.5f)/n-.625f)-.26f;
                    const float dy=std::abs((y+.5f)/n-.5f)-.12f;
                    const float dz=(z+.5f)/n-.60f;
                    const float t=std::clamp(std::max(dx,std::max(dy,dz))/.18f,0.f,1.f);
                    lbm.u.x[k]=inlet*t*t*(3.f-2.f*t);
                }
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
        const uint pairs=road && step>steps*3/4 ? stride/2 : 1;
        if(n==256||road) {
            if(pairs>1) {
                // Integrate every time step in the averaging window. Sampling
                // one pair every stride aliases fast pressure oscillations.
                prior=float3(0.f);
                for(uint s=0;s<pairs;s++) {
                    lbm.run(1,steps);
                    const float3 odd=lbm.object_force();
                    lbm.run(1,steps);
                    const float3 even=lbm.object_force();
                    odd_sum+=odd.x;even_sum+=even.x;
                    prior+=odd+even;
                }
            } else {
                lbm.run(stride-1,steps);
                prior=lbm.object_force();
                lbm.run(1,steps);
            }
        } else lbm.run(stride,steps);
        // Refresh the time-indexed cache on every job, even at identical durations.
        if(step==stride)lbm.update_fields();
        float3 force=pairs>1 ? prior*(.5f/pairs) : lbm.object_force();
        if(pairs==1 && (n==256||road)) {
            if(step>steps*3/4){odd_sum+=prior.x;even_sum+=force.x;}
            force=(prior+force)*0.5f;
        }
        if(!std::isfinite(force.x+force.y+force.z))fail_job("Non-finite boundary force.");
        std::cerr << "DX SAMPLE " << step << " " << force.x << " " << force.y << " " << force.z << std::endl;
    }
    if(n==256||road) {
        const double gap=2.*std::abs(odd_sum-even_sum)/std::max(1.e-12,std::abs(odd_sum+even_sum));
        if(!std::isfinite(gap)||gap>.1) {
            std::cerr << "DX ERROR Unresolved odd/even drag oscillation " << 100.*gap << "%." << std::endl;
            std::exit(2);
        }
        std::ofstream out(folder+"sampling.json");
        out << "{\"method\":\"rest-paired-v1\",\"parity_gap_pct\":" << 100.*gap;
        if(road)out << ",\"road_face\":" << low << ",\"belt_inlet_ratio\":1,\"contact_cells\":" << contact << ",\"samples\":" << steps/4;
        out << "}";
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
