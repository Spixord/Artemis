#include "occt_bridge.h"

#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <STEPControl_Reader.hxx>
#include <TopExp_Explorer.hxx>
#include <TopoDS.hxx>
#include <IFSelect_ReturnStatus.hxx>
#include <Standard_Failure.hxx>

#include <algorithm>
#include <sstream>
#include <string>
#include <vector>

static char* dup_cstr(const std::string& s) {
    char* out = static_cast<char*>(std::malloc(s.size() + 1));
    if (!out) return nullptr;
    std::memcpy(out, s.c_str(), s.size() + 1);
    return out;
}

static std::string escape_json(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (char c : s) {
        switch (c) {
            case '\\': out += "\\\\"; break;
            case '"':  out += "\\\""; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:   out += c; break;
        }
    }
    return out;
}

static std::string make_json_array_f32(const std::vector<float>& values) {
    std::ostringstream os;
    os << "[";
    for (std::size_t i = 0; i < values.size(); ++i) {
        if (i) os << ",";
        os << values[i];
    }
    os << "]";
    return os.str();
}

static std::string make_json_array_u32(const std::vector<std::uint32_t>& values) {
    std::ostringstream os;
    os << "[";
    for (std::size_t i = 0; i < values.size(); ++i) {
        if (i) os << ",";
        os << values[i];
    }
    os << "]";
    return os.str();
}

static std::string make_error_json(const std::string& msg) {
    std::ostringstream os;
    os << R"({"ok":false,"positions":[],"indices":[],"meta":null,"error":")"
       << escape_json(msg)
       << R"("})";
    return os.str();
}

extern "C" OCCT_EXPORT char* occt_import_step_preview(const char* vfs_path, float quality) {
    try {
        if (!vfs_path || !*vfs_path) {
            return dup_cstr(make_error_json("missing VFS path"));
        }

        STEPControl_Reader reader;
        if (reader.ReadFile(vfs_path) != IFSelect_RetDone) {
            return dup_cstr(make_error_json("STEP read failed"));
        }

        if (!reader.TransferRoots()) {
            return dup_cstr(make_error_json("STEP transfer failed"));
        }

        TopoDS_Shape shape = reader.OneShape();
        if (shape.IsNull()) {
            return dup_cstr(make_error_json("empty STEP shape"));
        }

        const double deflection = std::max<double>(0.01, quality);
        BRepMesh_IncrementalMesh mesher(shape, deflection);
        mesher.Perform();

        std::vector<float> positions;
        std::vector<std::uint32_t> indices;

        for (TopExp_Explorer faceExp(shape, TopAbs_FACE); faceExp.More(); faceExp.Next()) {
            const TopoDS_Face face = TopoDS::Face(faceExp.Current());
            TopLoc_Location loc;
            Handle(Poly_Triangulation) tri = BRep_Tool::Triangulation(face, loc);
            if (tri.IsNull()) continue;

            const gp_Trsf trsf = loc.Transformation();

            for (int t = 1; t <= tri->NbTriangles(); ++t) {
                const Poly_Triangle triFace = tri->Triangle(t);
                int n1, n2, n3;
                triFace.Get(n1, n2, n3);

                const auto base = static_cast<std::uint32_t>(positions.size() / 3);

                auto emit_node = [&](const int n) {
                    gp_Pnt p = tri->Node(n);
                    p.Transform(trsf);
                    positions.push_back(static_cast<float>(p.X()));
                    positions.push_back(static_cast<float>(p.Y()));
                    positions.push_back(static_cast<float>(p.Z()));
                };

                emit_node(n1);
                emit_node(n2);
                emit_node(n3);

                indices.push_back(base + 0);
                indices.push_back(base + 1);
                indices.push_back(base + 2);
            }
        }

        std::ostringstream meta;
        meta << "{"
             << R"("file_name":")" << escape_json(vfs_path) << R"(",)"
             << R"("format":"STEP",)"
             << R"("unit":"mm",)"
             << R"("vertex_count":)" << (positions.size() / 3) << ","
             << R"("face_count":)" << (indices.size() / 3) << ","
             << R"("bounding_box":[[0,0,0],[0,0,0]],)"
             << R"("warnings":[])"
             << "}";

        std::ostringstream out;
        out << "{"
            << R"("ok":true,)"
            << R"("positions":)" << make_json_array_f32(positions) << ","
            << R"("indices":)" << make_json_array_u32(indices) << ","
            << R"("meta":)" << meta.str() << ","
            << R"("error":null)"
            << "}";

        return dup_cstr(out.str());
    } catch (const Standard_Failure& e) {
        const char* msg = e.what();
        return dup_cstr(make_error_json(msg ? msg : "OCCT failure"));
    } catch (const std::exception& e) {
        return dup_cstr(make_error_json(e.what()));
    } catch (...) {
        return dup_cstr(make_error_json("unknown native exception"));
    }
}

extern "C" OCCT_EXPORT void occt_free_string(char* s) {
    std::free(s);
}
