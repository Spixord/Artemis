use crate::core::domains::modeling::runtime::edit::extrude::plans::{
    DIR_CUSTOM_AXIS, ExtrudePlanKey,
};
use glam::Vec3A;

pub(super) fn fnv1a_u32_slice(data: &[u32]) -> u64 {
    let mut h: u64 = 14_695_981_039_346_656_037;
    for &v in data {
        for b in v.to_le_bytes() {
            h ^= b as u64;
            h = h.wrapping_mul(1_099_511_628_211);
        }
    }
    h
}

pub(super) fn make_key(
    src_topology_version: u32,
    selected_elements: &[u32],
    element_type: u8,
    dir_mode: u32,
    individual_faces: bool,
    create_caps: bool,
    custom_axis: Vec3A,
) -> ExtrudePlanKey {
    let mut sorted = selected_elements.to_vec();
    sorted.sort_unstable();
    let selection_fingerprint = fnv1a_u32_slice(&sorted);

    let custom_axis_bits = if dir_mode == DIR_CUSTOM_AXIS {
        [
            custom_axis.x.to_bits(),
            custom_axis.y.to_bits(),
            custom_axis.z.to_bits(),
        ]
    } else {
        [0, 0, 0]
    };

    ExtrudePlanKey {
        src_topology_version,
        selection_fingerprint,
        element_type,
        dir_mode: dir_mode as u8,
        individual_faces,
        create_caps,
        custom_axis_bits,
    }
}
