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

struct OcctImportOptions {
  float linear_deflection;
  float angular_deflection;
  bool heal;
  bool triangulate_in_parallel;
};

struct OcctMeshResult {
  float* positions;        // packed xyzxyz...
  std::size_t positions_len;

  std::uint32_t* indices;   // triangle indices
  std::size_t indices_len;

  char* meta_json;          // UTF-8 JSON
  std::size_t meta_json_len;

  char* error_json;         // UTF-8 JSON
  std::size_t error_json_len;
};

// WebAssembly entry point
// vfs_path is a path inside Emscripten's virtual filesystem
OCCT_EXPORT const char* occt_import_step_preview_json(const char* vfs_path, float quality);

// Frees strings returned by occt_import_step_preview_json.
OCCT_EXPORT void occt_free_string(const char* s);

}