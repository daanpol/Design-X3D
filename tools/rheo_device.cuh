// Design X3D CUDA adapter for OpenRheo's thermal cavity test.
#pragma once
#include <cuda_runtime.h>
#include <cstdio>
#include <cstdlib>

namespace dx {
inline void check(cudaError_t result) {
    if (result != cudaSuccess) {
        std::fprintf(stderr, "CUDA failure %s\n", cudaGetErrorString(result));
        std::exit(2);
    }
}
template<class T> struct Buffer {
    T* dev;
    size_t bytes;
    template<class Host> explicit Buffer(const Host& v) : bytes(v.size()*sizeof(T)) {
        check(cudaMalloc(&dev, bytes));
        check(cudaMemcpy(dev, v.data(), bytes, cudaMemcpyHostToDevice));
    }
    Buffer(const Buffer&) = delete;
    Buffer& operator=(const Buffer&) = delete;
    ~Buffer() { cudaFree(dev); }
    void read(T* dst) const { check(cudaMemcpy(dst, dev, bytes, cudaMemcpyDeviceToHost)); }
};
template<class Op> __global__ void each(size_t n, Op op) {
    const size_t i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i<n) op(i);
}
template<class Op> void launch(size_t n, Op op) {
    each<<<(n+255)/256,256>>>(n,op);
    check(cudaPeekAtLastError());
}
} // namespace dx
