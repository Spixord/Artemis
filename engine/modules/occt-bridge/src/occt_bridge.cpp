#include "occt_bridge.h"

#include <STEPCAFControl_Reader.hxx>
#include <XCAFApp_Application.hxx>
#include <TDocStd_Document.hxx>
#include <TCollection_ExtendedString.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <Standard_Failure.hxx>

#include <string>

static char* dup_cstr(const std::string& s) {
    char* out = static_cast<char*>(std::malloc(s.size() + 1));
    if (!out) {
        return nullptr;
    }
    std::memcpy(out, s.c_str(), s.size() + 1);
    return out;
}

static const char* make_error_json(const std::string& msg) {
    return dup_cstr(std::string(R"({"error":")") + msg + R"("})");
}

extern "C" OCCT_EXPORT const char* occt_import_step_preview_json(const char* vfs_path, float quality) {
    try {
        if (!vfs_path || !*vfs_path) {
            return make_error_json("missing VFS path");
        }

        STEPCAFControl_Reader reader;

        // In the browser build, the JS loader writes uploaded bytes into Emscripten's VFS,
        // then passes the temporary path here.
        if (const IFSelect_ReturnStatus status = reader.ReadFile(vfs_path); status != IFSelect_RetDone) {
            return make_error_json("STEP read failed");
        }

        // Keep the real OCCT pipeline here:
        // 1) Transfer STEP into an XDE document
        // 2) Run shape healing / sewing if needed
        // 3) Tessellate with BRepMesh_IncrementalMesh
        // 4) Extract triangles, normals, metadata
        // 5) Serialize the preview payload
        //
        // For now, this is just the bridge shape and ABI.



        (void)quality;

        const std::string json = R"({
            "positions": [],
            "indices": [],
            "meta": {
                "file_name": "",
                "format": "STEP",
                "unit": "mm",
                "vertex_count": 0,
                "face_count": 1000,
                "bounding_box": [[0,0,0],[0,0,0]],
                "warnings": []
            }
        })";

        return dup_cstr(json);
    } catch (const Standard_Failure& e) {
        const char* msg = e.what();
        return make_error_json(msg ? msg : "OCCT failure");
    } catch (const std::exception& e) {
        return make_error_json(e.what());
    } catch (...) {
        return make_error_json("unknown native exception");
    }
}

extern "C" OCCT_EXPORT void occt_free_string(const char* s) {
    std::free(const_cast<char*>(s));
}