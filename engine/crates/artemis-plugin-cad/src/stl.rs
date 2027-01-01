use crate::ffi::{CadPartMeta, ImportMeta, ImportedMesh};
use std::collections::HashMap;

const HEADER_BYTES: usize = 84;
const TRIANGLE_BYTES: usize = 50;
const NORMAL_BYTES: usize = 12;
const MAX_STL_BYTES: usize = 256 * 1024 * 1024;
const IDENTITY_3X4: [f64; 12] = [1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0.];

// Swap for rustc_hash::FxHashMap if profiling shows hashing dominates on huge files.
type WeldMap = HashMap<[u32; 3], u32>;

struct Welded {
    positions: Vec<[f32; 3]>,
    indices: Vec<u32>,
    bounding_box: [[f32; 3]; 2],
}

/// Parses binary or ASCII STL, welds identical vertices, then splits the mesh into
/// connected components. Each component becomes a part (ids 1..=N) under root 0.
pub fn import(
    file_name: &str,
    bytes: &[u8],
) -> Result<(ImportMeta, HashMap<u64, ImportedMesh>), String> {
    if bytes.is_empty() || bytes.len() > MAX_STL_BYTES {
        return Err(format!(
            "{file_name}: file size is outside the supported range"
        ));
    }

    let welded = match binary_triangle_count(bytes) {
        Some(count) => weld(binary_triangles(bytes), count),
        None => {
            let soup = parse_ascii(bytes)?;
            weld(
                soup.chunks_exact(9)
                    .map(|c| <[f32; 9]>::try_from(c).unwrap()),
                soup.len() / 9,
            )
        }
    }
    .map_err(|e| format!("{file_name}: {e}"))?;

    let components = split_components(&welded);

    let stem = file_name
        .rsplit_once('.')
        .map_or(file_name, |(stem, _)| stem);
    let name = if stem.is_empty() { "STL Part" } else { stem };
    let multi = components.len() > 1;

    let parts: Vec<CadPartMeta> = (0..components.len())
        .map(|i| CadPartMeta {
            id: i as u64 + 1,
            parent_id: 0,
            name: if multi {
                format!("{name} {}", i + 1)
            } else {
                name.to_string()
            },
            is_assembly: false,
            is_component: false,
            has_geometry: true,
            visible: true,
            transform: IDENTITY_3X4.to_vec(),
            world_transform: IDENTITY_3X4.to_vec(),
        })
        .collect();

    let vertex_count = components.iter().map(|m| m.positions.len()).sum();
    let face_count = components.iter().map(|m| m.indices.len() / 3).sum();

    let meta = ImportMeta {
        asset_id: 0,
        file_name: file_name.to_string(),
        format: "STL".to_string(),
        unit: "mm".to_string(), // STL is unitless; matches the STEP default
        root_count: 1,
        part_count: parts.len(),
        vertex_count,
        face_count,
        bounding_box: welded.bounding_box,
        parts,
    };

    let meshes = components
        .into_iter()
        .enumerate()
        .map(|(i, mesh)| (i as u64 + 1, mesh))
        .collect();

    Ok((meta, meshes))
}

/// Groups triangles into connected components (shared welded vertices) using union-find.
fn split_components(welded: &Welded) -> Vec<ImportedMesh> {
    fn find(parent: &mut [u32], mut x: u32) -> u32 {
        while parent[x as usize] != x {
            parent[x as usize] = parent[parent[x as usize] as usize];
            x = parent[x as usize];
        }
        x
    }

    let mut parent: Vec<u32> = (0..welded.positions.len() as u32).collect();

    for tri in welded.indices.chunks_exact(3) {
        let a = find(&mut parent, tri[0]);
        for &v in &tri[1..] {
            let b = find(&mut parent, v);
            if a != b {
                parent[b as usize] = a;
            }
        }
    }

    // Each vertex belongs to exactly one component, so one global remap table is enough.
    let mut remap = vec![u32::MAX; welded.positions.len()];
    let mut component_of_root: HashMap<u32, usize> = HashMap::new();
    let mut meshes: Vec<ImportedMesh> = Vec::new();

    for tri in welded.indices.chunks_exact(3) {
        let root = find(&mut parent, tri[0]);
        let c = *component_of_root.entry(root).or_insert_with(|| {
            meshes.push(ImportedMesh {
                positions: Vec::new(),
                indices: Vec::new(),
            });
            meshes.len() - 1
        });

        let mesh = &mut meshes[c];
        for &v in tri {
            if remap[v as usize] == u32::MAX {
                remap[v as usize] = mesh.positions.len() as u32;
                mesh.positions.push(welded.positions[v as usize]);
            }
            mesh.indices.push(remap[v as usize]);
        }
    }

    meshes
}

/// Binary STL is the only layout whose size is exactly header + count * 50.
/// Checked first because some binary files also begin with "solid".
fn binary_triangle_count(bytes: &[u8]) -> Option<usize> {
    let count = u32::from_le_bytes(bytes.get(80..84)?.try_into().ok()?) as usize;
    let expected = count
        .checked_mul(TRIANGLE_BYTES)?
        .checked_add(HEADER_BYTES)?;
    (expected == bytes.len()).then_some(count)
}

fn binary_triangles(bytes: &[u8]) -> impl Iterator<Item = [f32; 9]> + '_ {
    bytes[HEADER_BYTES..]
        .chunks_exact(TRIANGLE_BYTES)
        .map(|record| {
            let mut tri = [0f32; 9];
            for (slot, v) in tri
                .iter_mut()
                .zip(record[NORMAL_BYTES..NORMAL_BYTES + 36].chunks_exact(4))
            {
                *slot = f32::from_le_bytes([v[0], v[1], v[2], v[3]]);
            }
            tri
        })
}

/// 9 floats per triangle.
fn parse_ascii(bytes: &[u8]) -> Result<Vec<f32>, String> {
    let text = std::str::from_utf8(bytes).map_err(|_| "not a valid STL file".to_string())?;

    let is_solid = text
        .trim_start()
        .get(..5)
        .is_some_and(|s| s.eq_ignore_ascii_case("solid"));
    if !is_solid {
        return Err("not a valid STL file".into());
    }

    let mut soup = Vec::new();
    let mut tokens = text.split_ascii_whitespace();

    while let Some(token) = tokens.next() {
        if token.eq_ignore_ascii_case("vertex") {
            for _ in 0..3 {
                let value = tokens
                    .next()
                    .ok_or("truncated vertex")?
                    .parse::<f32>()
                    .map_err(|e| format!("malformed ASCII STL: {e}"))?;
                soup.push(value);
            }
        }
    }

    if soup.is_empty() || soup.len() % 9 != 0 {
        return Err("malformed ASCII STL".into());
    }

    Ok(soup)
}

/// Merges bit-identical vertices and drops degenerate triangles.
/// Streams triangles so the unwelded soup is never materialized for binary files.
fn weld(triangles: impl Iterator<Item = [f32; 9]>, triangle_hint: usize) -> Result<Welded, String> {
    let mut lookup = WeldMap::with_capacity(triangle_hint / 2 + 1);
    let mut positions: Vec<[f32; 3]> = Vec::with_capacity(triangle_hint / 2 + 1);
    let mut indices: Vec<u32> = Vec::with_capacity(triangle_hint * 3);
    let mut min = [f32::INFINITY; 3];
    let mut max = [f32::NEG_INFINITY; 3];

    for tri in triangles {
        let mut ids = [0u32; 3];

        for (k, id) in ids.iter_mut().enumerate() {
            // "+ 0.0" folds -0.0 into +0.0 so both weld together.
            let p = [tri[k * 3] + 0.0, tri[k * 3 + 1] + 0.0, tri[k * 3 + 2] + 0.0];

            if !(p[0].is_finite() && p[1].is_finite() && p[2].is_finite()) {
                return Err("STL contains non-finite coordinates".into());
            }

            let key = [p[0].to_bits(), p[1].to_bits(), p[2].to_bits()];

            *id = *lookup.entry(key).or_insert_with(|| {
                let index = positions.len() as u32;
                positions.push(p);
                for axis in 0..3 {
                    min[axis] = min[axis].min(p[axis]);
                    max[axis] = max[axis].max(p[axis]);
                }
                index
            });
        }

        if ids[0] != ids[1] && ids[1] != ids[2] && ids[0] != ids[2] {
            indices.extend_from_slice(&ids);
        }
    }

    if indices.is_empty() {
        return Err("no valid triangles found".into());
    }

    positions.shrink_to_fit();
    indices.shrink_to_fit();

    Ok(Welded {
        positions,
        indices,
        bounding_box: [min, max],
    })
}
