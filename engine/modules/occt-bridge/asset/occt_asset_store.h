#pragma once

#include "occt_asset.h"

#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <unordered_map>

class OcctAssetStore {
public:
    static OcctAssetStore& instance();

    std::uint64_t insert_asset(std::shared_ptr<OcctAsset> asset);
    std::shared_ptr<OcctAsset> get_asset(std::uint64_t id);

    void remove_asset(std::uint64_t id);

private:
    OcctAssetStore() = default;

    std::atomic<std::uint64_t> next_id_{1};

    std::mutex mutex_;

    std::unordered_map<
        std::uint64_t,
        std::shared_ptr<OcctAsset>
    > assets_;
};

class OcctMeshStore {
public:
    static OcctMeshStore& instance();

    std::uint64_t insert_mesh(std::shared_ptr<OcctMesh> mesh);
    std::shared_ptr<OcctMesh> get_mesh(std::uint64_t id);

    void remove_mesh(std::uint64_t id);

private:
    OcctMeshStore() = default;

    std::atomic<std::uint64_t> next_id_{1};

    std::mutex mutex_;

    std::unordered_map<
        std::uint64_t,
        std::shared_ptr<OcctMesh>
    > meshes_;
};
