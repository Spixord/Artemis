#include "occt_asset.h"

const OcctPart* OcctAsset::find_part(const std::uint64_t part_id) const {
    for (const auto& part : parts) {
        if (part.id == part_id) {
            return &part;
        }
    }

    return nullptr;
}

OcctPart* OcctAsset::find_part(const std::uint64_t part_id) {
    for (auto& part : parts) {
        if (part.id == part_id) {
            return &part;
        }
    }

    return nullptr;
}

std::vector<std::uint64_t> OcctAsset::geometry_part_ids() const {
    std::vector<std::uint64_t> result;

    result.reserve(parts.size());

    for (const auto& part : parts) {
        if (part.has_geometry) {
            result.push_back(part.id);
        }
    }

    return result;
}