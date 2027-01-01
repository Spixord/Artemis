#pragma once

#include <cstddef>
#include <cstdint>

#ifdef __EMSCRIPTEN__
    #include <emscripten/emscripten.h>
    #define OCCT_EXPORT EMSCRIPTEN_KEEPALIVE
#else
    #define OCCT_EXPORT
#endif

extern "C" {

OCCT_EXPORT int occt_init_threadpool(int threads);

// Returns an opaque asset handle.
// Returns 0 on failure.
// The optional error_json is a malloc'd JSON string.
// Free with occt_free_string().
OCCT_EXPORT std::uint64_t occt_asset_load_step(
    const char* vfs_path,
    char** error_json
);

// Opens a BinXCAF (.xbf) document produced by the native translator.
OCCT_EXPORT std::uint64_t occt_asset_load_xbf(
    const char* vfs_path,
    char** error_json
);

OCCT_EXPORT void occt_asset_free(
    std::uint64_t asset_id
);

// Small JSON containing only document/part metadata.
// NO mesh arrays.
OCCT_EXPORT char* occt_asset_get_structure_json(
    std::uint64_t asset_id
);

// ---------------------------------------------------------
// Mesh lifecycle
// ---------------------------------------------------------

OCCT_EXPORT std::uint64_t occt_asset_tessellate_part(
    std::uint64_t asset_id,
    std::uint64_t part_id,
    double linear_deflection,
    double angular_deflection,
    bool relative_deflection,
    bool parallel,
    char** error_json
);

OCCT_EXPORT std::uint32_t occt_asset_mesh_all(
    std::uint64_t asset_id,
    double linear_deflection,
    double angular_deflection,
    bool relative_deflection,
    bool parallel,
    char** error_json
);

OCCT_EXPORT void occt_mesh_free(
    std::uint64_t mesh_id
);

// ---------------------------------------------------------
// Mesh data access
// ---------------------------------------------------------

OCCT_EXPORT const float* occt_mesh_positions(
    std::uint64_t mesh_id,
    std::size_t* float_count
);

OCCT_EXPORT const std::uint32_t* occt_mesh_indices(
    std::uint64_t mesh_id,
    std::size_t* index_count
);

OCCT_EXPORT std::uint64_t occt_mesh_vertex_count(
    std::uint64_t mesh_id
);

OCCT_EXPORT std::uint64_t occt_mesh_face_count(
    std::uint64_t mesh_id
);

// ---------------------------------------------------------
// Memory
// ---------------------------------------------------------

OCCT_EXPORT void occt_free_string(char* s);

}