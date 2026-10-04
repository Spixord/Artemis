use crate::core::resources::mesh::Mesh;
use artemis_plugin_api::MeshHandle;

#[derive(Debug, Default)]
pub(crate) struct MeshPool {
    meshes: Vec<Option<Mesh>>,
}

impl MeshPool {
    pub fn insert(&mut self, mesh: Mesh) -> MeshHandle {
        let id = self.meshes.len() as u32;

        self.meshes.push(Some(mesh));

        MeshHandle(id)
    }

    pub fn get(&self, handle: MeshHandle) -> Option<&Mesh> {
        self.meshes.get(handle.0 as usize)?.as_ref()
    }

    pub fn get_mut(&mut self, handle: MeshHandle) -> Option<&mut Mesh> {
        self.meshes.get_mut(handle.0 as usize)?.as_mut()
    }

    pub fn delete(&mut self, handle: MeshHandle) {
        if let Some(slot) = self.meshes.get_mut(handle.0 as usize) {
            *slot = None;
        }
    }

    pub fn contains(&self, handle: MeshHandle) -> bool {
        self.get(handle).is_some()
    }
}
