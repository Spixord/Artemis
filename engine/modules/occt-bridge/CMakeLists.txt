cmake_minimum_required(VERSION 3.20)
project(occt_bridge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# OCCT WebAssembly installation root
set(OCCT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/occt/install-wasm")

add_executable(occt_bridge
        src/occt_bridge.cpp
)

target_include_directories(occt_bridge PRIVATE
        "${CMAKE_CURRENT_SOURCE_DIR}/include"
        "${OCCT_ROOT}/include/opencascade"
)

# WebAssembly static libraries installed by OCCT
target_link_directories(occt_bridge PRIVATE
        "${OCCT_ROOT}/lib"
)

target_link_libraries(occt_bridge PRIVATE
        TKDESTEP
        TKXCAF
        TKVCAF
        TKCAF
        TKLCAF
        TKXSBase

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
    target_link_options(occt_bridge PRIVATE
            "-O3"
            "-sMODULARIZE=1"
            "-sEXPORT_ES6=1"
            "-sALLOW_MEMORY_GROWTH=1"
            "-sFILESYSTEM=1"
            "-sEXPORTED_RUNTIME_METHODS=['ccall','cwrap','FS','UTF8ToString']"
            "-sEXPORTED_FUNCTIONS=['_occt_import_step_preview','_occt_free_string']"
    )
endif()