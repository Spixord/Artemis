cmake_minimum_required(VERSION 3.20)

project(occt_bridge LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

# Shared by both targets
set(BRIDGE_INCLUDES
        "${CMAKE_CURRENT_SOURCE_DIR}/include"
        "${CMAKE_CURRENT_SOURCE_DIR}/reader"
)

# Same OCCT version in both installs.
set(OCCT_LIBS
        TKDESTEP
        TKBinXCAF
        TKBin
        TKBinL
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
        TKBO

        TKGeomAlgo
        TKGeomBase
        TKG2d
        TKG3d

        TKernel
        TKMath
)

if(EMSCRIPTEN)
    # WASM bridge
    set(OCCT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/occt/install-wasm")

    add_executable(occt_bridge
            bridge/occt_bridge.cpp
            asset/occt_asset.cpp
            asset/occt_asset_store.cpp
    )

    target_include_directories(occt_bridge PRIVATE
            ${BRIDGE_INCLUDES}
            "${OCCT_ROOT}/include/opencascade"
    )

    target_link_directories(occt_bridge PRIVATE "${OCCT_ROOT}/lib")
    target_link_libraries(occt_bridge PRIVATE ${OCCT_LIBS})

    target_compile_options(occt_bridge PRIVATE "-O3" "-pthread")

    target_link_options(occt_bridge PRIVATE
            "-O3"
            "-pthread"
            "-sPTHREAD_POOL_SIZE=4"
            "-sMODULARIZE=1"
            "-sEXPORT_ES6=1"
            "-sALLOW_MEMORY_GROWTH=1"
            "-sINITIAL_MEMORY=512MB"
            "-sMAXIMUM_MEMORY=4GB"
            "-sFILESYSTEM=1"
            "-sEXPORTED_RUNTIME_METHODS=ccall,cwrap,FS,UTF8ToString,stringToUTF8,HEAPU8,HEAPU32,wasmMemory"
            "-sEXPORTED_FUNCTIONS=['_malloc','_free']"
    )
else()
    # Native STEP to XBF tool
    set(OCCT_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../../third_party/occt/install-native")

    add_executable(occt-step-translate
            reader/occt_step_translate.cpp
    )

    target_include_directories(occt-step-translate PRIVATE
            ${BRIDGE_INCLUDES}
            "${OCCT_ROOT}/inc"
    )

    target_link_directories(occt-step-translate PRIVATE
            "${OCCT_ROOT}/win64/vc14/lib"
    )

    target_link_libraries(occt-step-translate PRIVATE
            ${OCCT_LIBS}
            ws2_32
    )

    if(MSVC)
        target_compile_options(occt-step-translate PRIVATE
                /EHsc
        )
    endif()
endif()
