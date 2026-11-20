#include "occt_bridge.h"
#include "../asset/occt_asset.h"
#include "../asset/occt_asset_store.h"

#include <BRepBndLib.hxx>
#include <BRepMesh_IncrementalMesh.hxx>
#include <BRep_Tool.hxx>
#include <BRep_Builder.hxx>

#include <IMeshTools_Parameters.hxx>

#include <TopoDS.hxx>
#include <TopoDS_Compound.hxx>

#include <TopExp_Explorer.hxx>
#include <TopLoc_Location.hxx>
#include <TopTools_MapOfShape.hxx>

#include <IFSelect_ReturnStatus.hxx>

#include <STEPCAFControl_Reader.hxx>

#include <TDataStd_Name.hxx>
#include <TDF_LabelSequence.hxx>

#include <XCAFApp_Application.hxx>
#include <XCAFDoc_DocumentTool.hxx>
#include <XCAFDoc_ShapeTool.hxx>

#include <Standard_Failure.hxx>

#include <OSD_ThreadPool.hxx>

#include "../reader/occt_step_reader.h"
#include <BinXCAFDrivers.hxx>
#include <PCDM_ReaderStatus.hxx>
#include <TCollection_ExtendedString.hxx>

#include <algorithm>
#include <memory>
#include <sstream>
#include <string>

static char* dup_cstr(const std::string& s) {
    char* out = static_cast<char*>(
        std::malloc(s.size() + 1)
    );

    if (!out) {
        return nullptr;
    }

    std::memcpy(
        out,
        s.c_str(),
        s.size() + 1
    );

    return out;
}

static std::string escape_json(const std::string& s) {
    std::string out;

    out.reserve(s.size() + 8);

    for (const char c : s) {
        switch (c) {
            case '\\':
                out += "\\\\";
                break;

            case '"':
                out += "\\\"";
                break;

            case '\n':
                out += "\\n";
                break;

            case '\r':
                out += "\\r";
                break;

            case '\t':
                out += "\\t";
                break;

            default:
                out += c;
                break;
        }
    }

    return out;
}

static std::string make_error_json(
    const std::string& msg
) {
    std::ostringstream os;

    os << R"({"ok":false,"error":")"
       << escape_json(msg)
       << R"("})";

    return os.str();
}

static std::string make_matrix_json(
    const gp_Trsf& transform
) {
    std::ostringstream os;

    os << "["
       << transform.Value(1, 1) << ","
       << transform.Value(1, 2) << ","
       << transform.Value(1, 3) << ","
       << transform.Value(1, 4) << ","

       << transform.Value(2, 1) << ","
       << transform.Value(2, 2) << ","
       << transform.Value(2, 3) << ","
       << transform.Value(2, 4) << ","

       << transform.Value(3, 1) << ","
       << transform.Value(3, 2) << ","
       << transform.Value(3, 3) << ","
       << transform.Value(3, 4)

       << "]";

    return os.str();
}

static std::string label_name(
    const TDF_Label& label
) {
    Handle(TDataStd_Name) name_attr;

    if (!label.FindAttribute(
            TDataStd_Name::GetID(),
            name_attr
        )) {
        return {};
        }

    const TCollection_ExtendedString& extended =
        name_attr->Get();

    if (extended.IsEmpty()) {
        return {};
    }

    const TCollection_AsciiString utf8(extended);

    return std::string(
        utf8.ToCString()
    );
}


// =========================================================
// XDE tree extraction
// =========================================================

static void collect_label_tree(
    const Handle(XCAFDoc_ShapeTool)& shape_tool,
    const TDF_Label& label,
    std::uint64_t parent_id,
    const gp_Trsf& parent_transform,
    OcctAsset& asset,
    std::uint64_t& next_part_id
) {
    const bool is_assembly =
        shape_tool->IsAssembly(label);

    const bool is_component =
        shape_tool->IsComponent(label);

    OcctPart part;

    part.id = next_part_id++;
    part.parent_id = parent_id;

    part.label = label;

    part.name = label_name(label);

    if (part.name.empty()) {
        part.name = "Part " + std::to_string(part.id);
    }

    part.is_assembly = is_assembly;
    part.is_component = is_component;

    part.local_transform =
        shape_tool->GetLocation(label).Transformation();

    // XDE component locations are relative to their parent.
    // gp_Trsf composition follows OCCT's T2 * T1 convention.
    part.world_transform = parent_transform;

    part.world_transform.Multiply(
        part.local_transform
    );

    // -----------------------------------------------------
    // Resolve geometry
    // -----------------------------------------------------

    TDF_Label shape_label = label;

    if (is_component) {
        TDF_Label referred;

        if (shape_tool->GetReferredShape(label, referred)) {
            part.referred_label = referred;
            shape_label = referred;
        }
    }

    TopoDS_Shape shape;

    if (!shape_label.IsNull() &&
    shape_tool->GetShape(shape_label, shape) &&
    !shape.IsNull()) {

        // Keep geometry in part-local space.
        // Instance/assembly placement is represented by
        // part.world_transform and applied to the scene object.
        shape.Location(
            TopLoc_Location()
        );

        part.shape = shape;

        // Assembly nodes represent structure. Their child
        // components/parts provide the actual geometry.
        part.has_geometry = !part.is_assembly;
    }

    asset.parts.push_back(part);

    const std::uint64_t this_part_id =
        part.id;

    // -----------------------------------------------------
    // Assembly children
    // -----------------------------------------------------

    if (is_assembly) {
        TDF_LabelSequence children;

        if (shape_tool->GetComponents(
                label,
                children,
                false
            )) {

            for (int i = 1;
                 i <= children.Length();
                 ++i) {

                collect_label_tree(
                    shape_tool,
                    children.Value(i),
                    this_part_id,
                    part.world_transform,
                    asset,
                    next_part_id
                );
            }
        }
    }
}


// =========================================================
// Tessellation
// =========================================================

static void append_shape_mesh(
    const TopoDS_Shape& shape,
    OcctMesh& mesh
) {
    if (shape.IsNull()) {
        return;
    }

    for (TopExp_Explorer face_exp(
             shape,
             TopAbs_FACE
         );
         face_exp.More();
         face_exp.Next()) {

        const TopoDS_Face face =
            TopoDS::Face(
                face_exp.Current()
            );

        TopLoc_Location location;

        Handle(Poly_Triangulation)
            triangulation =
                BRep_Tool::Triangulation(
                    face,
                    location
                );

        if (triangulation.IsNull()) {
            continue;
        }

        const gp_Trsf face_transform =
            location.Transformation();

        const bool reversed = face.Orientation() == TopAbs_REVERSED;

        const auto base = static_cast<std::uint32_t>(mesh.positions.size() / 3);

        for (int n = 1; n <= triangulation->NbNodes(); ++n) {
            gp_Pnt point = triangulation->Node(n);
            point.Transform(face_transform);

            mesh.positions.push_back(static_cast<float>(point.X()));
            mesh.positions.push_back(static_cast<float>(point.Y()));
            mesh.positions.push_back(static_cast<float>(point.Z()));
        }

        for (int t = 1; t <= triangulation->NbTriangles(); ++t) {
            int n1, n2, n3;
            triangulation->Triangle(t).Get(n1, n2, n3);

            if (reversed) {
                std::swap(n2, n3);
            }

            mesh.indices.push_back(base + static_cast<std::uint32_t>(n1 - 1));
            mesh.indices.push_back(base + static_cast<std::uint32_t>(n2 - 1));
            mesh.indices.push_back(base + static_cast<std::uint32_t>(n3 - 1));
        }
    }
}

extern "C"
OCCT_EXPORT
int occt_init_threadpool(const int threads) {
    return OSD_ThreadPool::DefaultPool(threads > 0 ? threads : 1)->NbThreads();
}


struct StepTimer {
    std::chrono::steady_clock::time_point last = std::chrono::steady_clock::now();

    void lap(const char* label) {
        const auto now = std::chrono::steady_clock::now();
        const auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now - last).count();
        std::printf("[OCCT] %s: %lld ms\n", label, static_cast<long long>(ms));
        last = now;
    }
};

static void set_error(char** error_json, const std::string& msg) {
    if (error_json) {
        *error_json = dup_cstr(make_error_json(msg));
    }
}

// Shared by STEP and XBF loading: walks the XDE tree, computes bounds, stores the asset.
static std::uint64_t finalize_asset(const std::shared_ptr<OcctAsset>& asset, StepTimer& timer) {
    Handle(XCAFDoc_ShapeTool) shape_tool =
        XCAFDoc_DocumentTool::ShapeTool(asset->document->Main());

    if (shape_tool.IsNull()) {
        throw Standard_Failure("failed to acquire XCAF shape tool");
    }

    TDF_LabelSequence roots;
    shape_tool->GetFreeShapes(roots);
    asset->root_count = static_cast<std::uint64_t>(roots.Length());

    gp_Trsf identity;
    std::uint64_t next_part_id = 1;

    for (int i = 1; i <= roots.Length(); ++i) {
        collect_label_tree(shape_tool, roots.Value(i), 0, identity, *asset, next_part_id);
    }
    timer.lap("XDE hierarchy walk");

    asset->bounds.SetVoid();
    for (const auto& part : asset->parts) {
        if (part.has_geometry) {
            BRepBndLib::Add(part.shape, asset->bounds, false);
        }
    }
    timer.lap("Bounding box");

    const auto id = OcctAssetStore::instance().insert_asset(asset);
    if (id == 0) {
        throw Standard_Failure("failed to store OCCT asset");
    }
    return id;
}

// =========================================================
// Load STEP
// =========================================================

extern "C"
OCCT_EXPORT
std::uint64_t occt_asset_load_step(
    const char* vfs_path,
    char** error_json
) {
    if (error_json) {
        *error_json = nullptr;
    }

    try {
        if (!vfs_path || !*vfs_path) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "missing VFS path"
                    )
                );
            }

            return 0;
        }

        auto asset =
            std::make_shared<OcctAsset>();
            StepTimer timer;

        asset->source_path = vfs_path;

        // -------------------------------------------------
        // XDE application/document
        // -------------------------------------------------

        Handle(XCAFApp_Application) app =
            XCAFApp_Application::GetApplication();

        app->NewDocument(
            "MDTV-XCAF",
            asset->document
        );

        if (asset->document.IsNull()) {
            throw Standard_Failure(
                "failed to create XDE document"
            );
        }

        // -------------------------------------------------
        // STEP CAF reader
        // -------------------------------------------------

        STEPCAFControl_Reader reader;
        configure_step_reader(reader);

        const IFSelect_ReturnStatus status =
            reader.ReadFile(vfs_path);
            timer.lap("ReadFile (parse)");

        if (status != IFSelect_RetDone) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "STEP read failed"
                    )
                );
            }

            return 0;
        }

        if (!reader.Transfer(
                asset->document
            )) {

            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "STEP XDE transfer failed"
                    )
                );
            }

            return 0;
        }

        timer.lap("Transfer (STEP -> B-rep/XDE)");

        return finalize_asset(asset, timer);

    } catch (const Standard_Failure& e) {

        if (error_json) {
            const char* msg = e.what();

            *error_json = dup_cstr(
                make_error_json(
                    msg
                        ? msg
                        : "OCCT failure"
                )
            );
        }

        return 0;

    } catch (const std::exception& e) {

        if (error_json) {
            *error_json = dup_cstr(
                make_error_json(
                    e.what()
                )
            );
        }

        return 0;

    } catch (...) {

        if (error_json) {
            *error_json = dup_cstr(
                make_error_json(
                    "unknown native exception"
                )
            );
        }

        return 0;
    }
}

extern "C"
OCCT_EXPORT
std::uint64_t occt_asset_load_xbf(const char* vfs_path, char** error_json) {
    if (error_json) {
        *error_json = nullptr;
    }

    try {
        if (!vfs_path || !*vfs_path) {
            set_error(error_json, "missing VFS path");
            return 0;
        }

        auto asset = std::make_shared<OcctAsset>();
        StepTimer timer;
        asset->source_path = vfs_path;

        Handle(XCAFApp_Application) app = XCAFApp_Application::GetApplication();
        static const bool formats_defined = (BinXCAFDrivers::DefineFormat(app), true);
        (void)formats_defined;

        const PCDM_ReaderStatus status =
            app->Open(TCollection_ExtendedString(vfs_path, true), asset->document);
        timer.lap("Open BinXCAF");

        if (status != PCDM_RS_OK || asset->document.IsNull()) {
            set_error(error_json, "BinXCAF open failed");
            return 0;
        }

        return finalize_asset(asset, timer);
    } catch (const Standard_Failure& e) {
        set_error(error_json, e.what() ? e.what() : "OCCT failure");
        return 0;
    } catch (const std::exception& e) {
        set_error(error_json, e.what());
        return 0;
    } catch (...) {
        set_error(error_json, "unknown native exception");
        return 0;
    }
}

// =========================================================
// Asset structure JSON
// =========================================================

extern "C"
OCCT_EXPORT
char* occt_asset_get_structure_json(
    const std::uint64_t asset_id
) {
    try {
        const auto asset =
            OcctAssetStore::instance()
                .get_asset(asset_id);

        if (!asset) {
            return dup_cstr(
                make_error_json(
                    "unknown asset"
                )
            );
        }

        std::ostringstream os;

        os << "{";

        os << R"("ok":true,)";
        os << R"("asset_id":)"
           << asset->id
           << ",";

        os << R"("format":"STEP",)";
        os << R"("unit":")"
           << escape_json(asset->unit)
           << "\",";

        os << R"("root_count":)"
           << asset->root_count
           << ",";

        os << R"("part_count":)"
           << asset->parts.size()
           << ",";

        // -------------------------------------------------
        // Bounds
        // -------------------------------------------------

        os << R"("bounding_box":)";

        if (asset->bounds.IsVoid()) {

            os << "[[0,0,0],[0,0,0]]";

        } else {

            double xmin;
            double ymin;
            double zmin;

            double xmax;
            double ymax;
            double zmax;

            asset->bounds.Get(
                xmin,
                ymin,
                zmin,
                xmax,
                ymax,
                zmax
            );

            os << "[["
               << xmin << ","
               << ymin << ","
               << zmin
               << "],["
               << xmax << ","
               << ymax << ","
               << zmax
               << "]]";
        }

        os << ",";

        // -------------------------------------------------
        // Parts
        // -------------------------------------------------

        os << R"("parts":[)";

        for (std::size_t i = 0;
             i < asset->parts.size();
             ++i) {

            if (i != 0) {
                os << ",";
            }

            const auto& part =
                asset->parts[i];

            os << "{";

            os << R"("id":)"
               << part.id
               << ",";

            os << R"("parent_id":)"
               << part.parent_id
               << ",";

            os << R"("name":")"
               << escape_json(part.name)
               << "\",";

            os << R"("is_assembly":)"
               << (part.is_assembly
                       ? "true"
                       : "false")
               << ",";

            os << R"("is_component":)"
               << (part.is_component
                       ? "true"
                       : "false")
               << ",";

            os << R"("has_geometry":)"
               << (part.has_geometry
                       ? "true"
                       : "false")
               << ",";

            os << R"("visible":)"
               << (part.visible
                       ? "true"
                       : "false")
               << ",";

            os << R"("transform":)"
               << make_matrix_json(
                    part.local_transform
                  )
               << ",";

            os << R"("world_transform":)"
               << make_matrix_json(
                    part.world_transform
                  );

            os << "}";
        }

        os << "]";

        os << "}";

        return dup_cstr(os.str());

    } catch (const Standard_Failure& e) {

        const char* msg = e.what();

        return dup_cstr(
            make_error_json(
                msg
                    ? msg
                    : "OCCT failure"
            )
        );

    } catch (const std::exception& e) {

        return dup_cstr(
            make_error_json(
                e.what()
            )
        );

    } catch (...) {

        return dup_cstr(
            make_error_json(
                "unknown native exception"
            )
        );
    }
}

extern "C"
OCCT_EXPORT
std::uint32_t occt_asset_mesh_all(
    const std::uint64_t asset_id,
    const double linear_deflection,
    const double angular_deflection,
    const bool relative_deflection,
    const bool parallel,
    char** error_json
) {
    if (error_json) {
        *error_json = nullptr;
    }

    try {
        const auto asset = OcctAssetStore::instance().get_asset(asset_id);

        if (!asset) {
            if (error_json) {
                *error_json = dup_cstr(make_error_json("unknown asset"));
            }
            return 0;
        }

        // One compound of unique shapes. Instances sharing a definition share
        // a TShape (locations were cleared), so IsSame() dedupes them.
        BRep_Builder builder;
        TopoDS_Compound compound;
        builder.MakeCompound(compound);

        TopTools_MapOfShape seen;

        for (const auto& part : asset->parts) {
            if (part.has_geometry && !part.shape.IsNull() && seen.Add(part.shape)) {
                builder.Add(compound, part.shape);
            }
        }

        IMeshTools_Parameters params;
        params.Deflection         = std::max(1e-6, linear_deflection);
        params.DeflectionInterior = params.Deflection;
        params.Angle              = std::max(1e-6, angular_deflection);
        params.AngleInterior      = params.Angle;
        params.Relative           = relative_deflection;
        params.InParallel         = parallel;

        BRepMesh_IncrementalMesh mesher(compound, params);

        if (!mesher.IsDone()) {
            if (error_json) {
                *error_json = dup_cstr(make_error_json("asset tessellation failed"));
            }
            return 0;
        }

        asset->meshed = true;
        return 1;

    } catch (const Standard_Failure& e) {
        if (error_json) {
            const char* msg = e.what();
            *error_json = dup_cstr(make_error_json(msg ? msg : "OCCT failure"));
        }
        return 0;
    } catch (const std::exception& e) {
        if (error_json) {
            *error_json = dup_cstr(make_error_json(e.what()));
        }
        return 0;
    } catch (...) {
        if (error_json) {
            *error_json = dup_cstr(make_error_json("unknown native exception"));
        }
        return 0;
    }
}

// =========================================================
// Tessellation
// =========================================================

extern "C"
OCCT_EXPORT
std::uint64_t occt_asset_tessellate_part(
    const std::uint64_t asset_id,
    const std::uint64_t part_id,
    const double linear_deflection,
    const double angular_deflection,
    const bool relative_deflection,
    const bool parallel,
    char** error_json
) {
    if (error_json) {
        *error_json = nullptr;
    }

    try {
        const auto asset =
            OcctAssetStore::instance()
                .get_asset(asset_id);

        if (!asset) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "unknown asset"
                    )
                );
            }

            return 0;
        }

        const OcctPart* part =
            asset->find_part(part_id);

        if (!part) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "unknown part"
                    )
                );
            }

            return 0;
        }

        if (!part->has_geometry ||
            part->shape.IsNull()) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "part has no geometry"
                    )
                );
            }

            return 0;
        }

        if (!asset->meshed) {
            // Fallback: mesh this part alone (sequential-loop behavior).
            BRepMesh_IncrementalMesh mesher(
                part->shape,
                std::max(1e-6, linear_deflection),
                relative_deflection,
                std::max(1e-6, angular_deflection),
                parallel
            );

            if (!mesher.IsDone()) {
                if (error_json) {
                    *error_json = dup_cstr(make_error_json("part tessellation failed"));
                }
                return 0;
            }
        }

        auto mesh = std::make_shared<OcctMesh>();

        append_shape_mesh(
            part->shape,
            *mesh
        );

        if (mesh->positions.empty() ||
            mesh->indices.empty()) {
            if (error_json) {
                *error_json = dup_cstr(
                    make_error_json(
                        "part tessellation produced empty mesh"
                    )
                );
            }

            return 0;
        }

        const auto mesh_id =
            OcctMeshStore::instance()
                .insert_mesh(mesh);

        if (mesh_id == 0) {
            throw Standard_Failure(
                "failed to store part mesh"
            );
        }

        return mesh_id;

    } catch (const Standard_Failure& e) {
        if (error_json) {
            const char* msg = e.what();

            *error_json = dup_cstr(
                make_error_json(
                    msg
                        ? msg
                        : "OCCT failure"
                )
            );
        }

        return 0;

    } catch (const std::exception& e) {
        if (error_json) {
            *error_json = dup_cstr(
                make_error_json(
                    e.what()
                )
            );
        }

        return 0;

    } catch (...) {
        if (error_json) {
            *error_json = dup_cstr(
                make_error_json(
                    "unknown native exception"
                )
            );
        }

        return 0;
    }
}


// =========================================================
// Mesh buffers
// =========================================================

extern "C"
OCCT_EXPORT
const float* occt_mesh_positions(
    const std::uint64_t mesh_id,
    std::size_t* float_count
) {
    if (float_count) {
        *float_count = 0;
    }

    const auto mesh =
        OcctMeshStore::instance()
            .get_mesh(mesh_id);

    if (!mesh) {
        return nullptr;
    }

    if (float_count) {
        *float_count =
            mesh->positions.size();
    }

    return mesh->positions.data();
}

extern "C"
OCCT_EXPORT
const std::uint32_t* occt_mesh_indices(
    const std::uint64_t mesh_id,
    std::size_t* index_count
) {
    if (index_count) {
        *index_count = 0;
    }

    const auto mesh =
        OcctMeshStore::instance()
            .get_mesh(mesh_id);

    if (!mesh) {
        return nullptr;
    }

    if (index_count) {
        *index_count =
            mesh->indices.size();
    }

    return mesh->indices.data();
}

extern "C"
OCCT_EXPORT
std::uint64_t occt_mesh_vertex_count(
    const std::uint64_t mesh_id
) {
    const auto mesh =
        OcctMeshStore::instance()
            .get_mesh(mesh_id);

    return mesh
        ? mesh->vertex_count()
        : 0;
}

extern "C"
OCCT_EXPORT
std::uint64_t occt_mesh_face_count(
    const std::uint64_t mesh_id
) {
    const auto mesh =
        OcctMeshStore::instance()
            .get_mesh(mesh_id);

    return mesh
        ? mesh->face_count()
        : 0;
}

extern "C"
OCCT_EXPORT
void occt_mesh_free(
    const std::uint64_t mesh_id
) {
    OcctMeshStore::instance()
        .remove_mesh(mesh_id);
}

extern "C"
OCCT_EXPORT
void occt_asset_free(
    const std::uint64_t asset_id
) {
    OcctAssetStore::instance()
        .remove_asset(asset_id);
}

extern "C"
OCCT_EXPORT
void occt_free_string(char* s) {
    std::free(s);
}
