use crate::core::mesh::Mesh;
use std::collections::VecDeque;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct MeshHandle(pub u32);

pub struct MeshPool {
    meshes: Vec<Option<Mesh>>,
    free_ids: VecDeque<u32>,
}

#[allow(dead_code)]
impl MeshPool {
    pub fn new() -> Self {
        Self {
            meshes: Vec::new(),
            free_ids: VecDeque::new(),
        }
    }

    pub fn insert(&mut self, mesh: Mesh) -> MeshHandle {
        if let Some(id) = self.free_ids.pop_front() {
            self.meshes[id as usize] = Some(mesh);
            MeshHandle(id)
        } else {
            let id = self.meshes.len() as u32;
            self.meshes.push(Some(mesh));
            MeshHandle(id)
        }
    }

    pub fn get(&self, handle: MeshHandle) -> Option<&Mesh> {
        self.meshes.get(handle.0 as usize)?.as_ref()
    }

    pub fn get_mut(&mut self, handle: MeshHandle) -> Option<&mut Mesh> {
        self.meshes.get_mut(handle.0 as usize)?.as_mut()
    }

    pub fn delete(&mut self, handle: MeshHandle) {
        if let Some(slot) = self.meshes.get_mut(handle.0 as usize) {
            if slot.is_some() {
                *slot = None;
                self.free_ids.push_back(handle.0);
            }
        }
    }

    // For GPU sync, iterate over dirty meshes
    pub fn iter_dirty_mut(&mut self) -> impl Iterator<Item = (MeshHandle, &mut Mesh)> {
        self.meshes.iter_mut().enumerate().filter_map(|(i, slot)| {
            slot.as_mut().and_then(|m| {
                if m.dirty() {
                    Some((MeshHandle(i as u32), m))
                } else {
                    None
                }
            })
        })
    }
}

impl Default for MeshPool {
    fn default() -> Self {
        Self::new()
    }
}
