#pragma once

#include <cstddef>

#ifdef __EMSCRIPTEN__
  #include <emscripten/emscripten.h>
  #define OCCT_EXPORT EMSCRIPTEN_KEEPALIVE
#else
  #define OCCT_EXPORT
#endif

extern "C" {

// Returns malloc'd UTF-8 JSON string.
// Free with occt_free_string.
OCCT_EXPORT char* occt_import_step_preview(const char* vfs_path, float quality);

OCCT_EXPORT void occt_free_string(char* s);

}