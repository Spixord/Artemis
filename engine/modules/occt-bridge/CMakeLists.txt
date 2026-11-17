cmake_minimum_required(VERSION 3.20)

project(occt_bridge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# OCCT WebAssembly installation root
set(OCCT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/occt/install-wasm")

add_executable(occt_bridge
        bridge/occt_bridge.cpp
        asset/occt_asset.cpp
        asset/occt_asset_store.cpp
)

target_include_directories(occt_bridge PRIVATE
        "${CMAKE_CURRENT_SOURCE_DIR}/include"
        "${OCCT_ROOT}/include/opencascade"
)

target_link_directories(occt_bridge PRIVATE
        "${OCCT_ROOT}/lib"
)

target_link_libraries(occt_bridge PRIVATE
        TKDESTEP
        TKXCAF
        TKVCAF
        TKCAF
        TKLCAF
        TKCDF
        TKXSBase

        TKV3d
        TKHLR
        TKService

        TKBRep
        TKMesh
        TKTopAlgo
        TKShHealing

        TKGeomAlgo
        TKGeomBase
        TKG2d
        TKG3d

        TKernel
        TKMath
)

if(EMSCRIPTEN)
    target_compile_options(occt_bridge PRIVATE
            "-O3"
            "-pthread"
        )

        target_link_options(occt_bridge PRIVATE
            "-O3"
            "-pthread"

            "-sPTHREAD_POOL_SIZE=4"

            "-sMODULARIZE=1"
            "-sEXPORT_ES6=1"
            "-sALLOW_MEMORY_GROWTH=1"
            "-sFILESYSTEM=1"

            "-sEXPORTED_RUNTIME_METHODS=ccall,cwrap,FS,UTF8ToString,stringToUTF8,HEAPU8,HEAPU32"
            "-sEXPORTED_FUNCTIONS=['_malloc','_free']"
        )
endif()
