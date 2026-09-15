#pragma once

#include <string>
#include <vector>

#include <Bnd_Box.hxx>
#include <gp_Trsf.hxx>
#include <TDF_Label.hxx>
#include <TDocStd_Document.hxx>
#include <TopoDS_Shape.hxx>

struct OcctPart {
    std::uint64_t id = 0;
    std::uint64_t parent_id = 0;

    std::string name;

    // XDE label representing this node.
    TDF_Label label;

    // Definition label if this node is an assembly component.
    TDF_Label referred_label;

    // Shape used for tessellation.
    TopoDS_Shape shape;

    // Transform of this instance relative to its parent.
    gp_Trsf local_transform;

    // Accumulated transform relative to asset root.
    gp_Trsf world_transform;

    bool is_assembly = false;
    bool is_component = false;
    bool visible = true;

    // True when this node represents actual geometry that can be meshed.
    bool has_geometry = false;
};

struct OcctAsset {
    std::uint64_t id = 0;

    std::string source_path;

    // XDE document owns the labels / assembly structure.
    Handle(TDocStd_Document) document;

    std::vector<OcctPart> parts;

    Bnd_Box bounds;

    std::uint64_t root_count = 0;

    // The coordinate system used internally by OCCT for this asset.
    // For your current pipeline, STEP is interpreted into MM.
    std::string unit = "mm";

    const OcctPart* find_part(std::uint64_t part_id) const;
    OcctPart* find_part(std::uint64_t part_id);

    std::vector<std::uint64_t> geometry_part_ids() const;
};

struct OcctMesh {
    std::uint64_t id = 0;

    std::vector<float> positions;
    std::vector<std::uint32_t> indices;

    std::uint64_t vertex_count() const {
        return static_cast<std::uint64_t>(positions.size() / 3);
    }

    std::uint64_t face_count() const {
        return static_cast<std::uint64_t>(indices.size() / 3);
    }
};