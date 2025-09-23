use std::collections::HashSet;

#[derive(Debug, Clone)]
pub struct Mesh {
    pub positions: Vec<f32>,
    pub loops: Vec<u32>,
    pub face_counts: Vec<u32>,
    pub triangles: Vec<u32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
}

impl Mesh {
    pub fn new() -> Self {
        Self {
            positions: Vec::new(),
            loops: Vec::new(),
            face_counts: Vec::new(),
            triangles: Vec::new(),
            normals: Vec::new(),
            uvs: Vec::new(),
        }
    }

    pub fn vertex_count(&self) -> usize {
        self.positions.len() / 3
    }

    /// produce deduped edge pairs for overlay as flattened pairs [v0,v1, v2,v3, ...]
    /// dedupe by canonical min/max ordering.
    pub fn edge_index_pairs(&self) -> Vec<u32> {
        let mut set = HashSet::<u64>::new();
        let mut out = Vec::<u32>::new();
        let mut off = 0usize;
        for &count in &self.face_counts {
            let k = count as usize;
            if k < 2 {
                off += k;
                continue;
            }
            for i in 0..k {
                let a = self.loops[off + i] as u64;
                let b = self.loops[off + ((i + 1) % k)] as u64;
                let (mn, mx) = if a < b { (a, b) } else { (b, a) };
                let key = (mn << 32) | mx;
                if set.insert(key) {
                    out.push(mn as u32);
                    out.push(mx as u32);
                }
            }
            off += k;
        }
        out
    }
}
