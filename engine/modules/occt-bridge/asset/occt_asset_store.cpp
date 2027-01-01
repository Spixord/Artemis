#include "occt_asset_store.h"

OcctAssetStore& OcctAssetStore::instance() {
    static OcctAssetStore store;
    return store;
}

std::uint64_t OcctAssetStore::insert_asset(
    std::shared_ptr<OcctAsset> asset
) {
    if (!asset) {
        return 0;
    }

    const std::uint64_t id = next_id_.fetch_add(
        1,
        std::memory_order_relaxed
    );

    asset->id = id;

    {
        std::lock_guard<std::mutex> lock(mutex_);
        assets_.emplace(id, std::move(asset));
    }

    return id;
}

std::shared_ptr<OcctAsset> OcctAssetStore::get_asset(
    const std::uint64_t id
) {
    if (id == 0) {
        return nullptr;
    }

    std::lock_guard<std::mutex> lock(mutex_);

    const auto it = assets_.find(id);

    if (it == assets_.end()) {
        return nullptr;
    }

    return it->second;
}

void OcctAssetStore::remove_asset(
    const std::uint64_t id
) {
    if (id == 0) {
        return;
    }

    std::lock_guard<std::mutex> lock(mutex_);
    assets_.erase(id);
}


// ---------------------------------------------------------
// Mesh store
// ---------------------------------------------------------

OcctMeshStore& OcctMeshStore::instance() {
    static OcctMeshStore store;
    return store;
}

std::uint64_t OcctMeshStore::insert_mesh(
    std::shared_ptr<OcctMesh> mesh
) {
    if (!mesh) {
        return 0;
    }

    const std::uint64_t id = next_id_.fetch_add(
        1,
        std::memory_order_relaxed
    );

    mesh->id = id;

    {
        std::lock_guard<std::mutex> lock(mutex_);
        meshes_.emplace(id, std::move(mesh));
    }

    return id;
}

std::shared_ptr<OcctMesh> OcctMeshStore::get_mesh(
    const std::uint64_t id
) {
    if (id == 0) {
        return nullptr;
    }

    std::lock_guard<std::mutex> lock(mutex_);

    const auto it = meshes_.find(id);

    if (it == meshes_.end()) {
        return nullptr;
    }

    return it->second;
}

void OcctMeshStore::remove_mesh(
    const std::uint64_t id
) {
    if (id == 0) {
        return;
    }

    std::lock_guard<std::mutex> lock(mutex_);
    meshes_.erase(id);
}