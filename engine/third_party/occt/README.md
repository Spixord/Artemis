call "D:\VS 2026 Community\VC\Auxiliary\Build\vcvars64.bat"

cmake -S source -B build
-DCMAKE_INSTALL_PREFIX=D:/Spixord-all/Artemis/engine/third_party/occt/install
-DCMAKE_BUILD_TYPE=Release
-DBUILD_LIBRARY_TYPE=Shared
-DBUILD_USE_VCPKG=ON
-DUSE_TBB=ON

cmake --build build --config Release --parallel

wasm:

emcmake cmake ../source "-DCMAKE_INSTALL_PREFIX=D:/Spixord-all/Artemis/engine/third_party/occt/install-wasm" -DCMAKE_BUILD_TYPE=Release -DBUILD_LIBRARY_TYPE=Static -DBUILD_USE_VCPKG=OFF -DUSE_TBB=OFF -DUSE_OPENGL=OFF -DUSE_GLES2=OFF -DUSE_FREETYPE=OFF -DUSE_VTK=OFF -DBUILD_MODULE_Draw=OFF -DBUILD_MODULE_Visualization=OFF -DBUILD_MODULE_ApplicationFramework=ON -DBUILD_MODULE_DataExchange=ON -DCMAKE_C_FLAGS="-O3 -pthread" -DCMAKE_CXX_FLAGS="-O3 -pthread"

cmake --build . --parallel

cmake --install .
