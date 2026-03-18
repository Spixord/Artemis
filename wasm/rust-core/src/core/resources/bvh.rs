use glam::Vec3A;

#[derive(Clone, Copy)]
pub struct BvhAabb {
    pub min: Vec3A,
    pub max: Vec3A,
}

impl BvhAabb {
    #[inline]
    pub fn empty() -> Self {
        Self {
            min: Vec3A::splat(f32::MAX),
            max: Vec3A::splat(f32::MIN),
        }
    }

    #[inline]
    pub fn from_point(p: Vec3A) -> Self {
        Self { min: p, max: p }
    }

    #[inline]
    pub fn expand(self, p: Vec3A) -> Self {
        Self {
            min: self.min.min(p),
            max: self.max.max(p),
        }
    }

    #[inline]
    pub fn union(self, other: BvhAabb) -> Self {
        Self {
            min: self.min.min(other.min),
            max: self.max.max(other.max),
        }
    }

    #[inline]
    pub fn centroid(self) -> Vec3A {
        (self.min + self.max) * 0.5
    }

    #[inline]
    pub fn surface_area(self) -> f32 {
        let d = (self.max - self.min).max(Vec3A::ZERO);
        2.0 * (d.x * d.y + d.y * d.z + d.z * d.x)
    }

    /// Slab test — returns entry t, or None on miss.
    #[inline]
    pub fn ray_intersect(self, origin: Vec3A, inv_dir: Vec3A) -> Option<f32> {
        let t0 = (self.min - origin) * inv_dir;
        let t1 = (self.max - origin) * inv_dir;
        let t_enter = t0.min(t1).max_element();
        let t_exit = t0.max(t1).min_element();
        if t_exit >= t_enter && t_exit >= 0.0 {
            Some(t_enter.max(0.0))
        } else {
            None
        }
    }
}

#[derive(Clone, Copy)]
pub struct BvhNode {
    pub aabb_min: Vec3A,
    pub left_or_prim: u32,
    pub aabb_max: Vec3A,
    pub prim_count: u32,
}

impl BvhNode {
    #[inline]
    fn aabb(self) -> BvhAabb {
        BvhAabb {
            min: self.aabb_min,
            max: self.aabb_max,
        }
    }
    #[inline]
    fn is_leaf(self) -> bool {
        self.prim_count > 0
    }
}

pub struct Bvh {
    pub nodes: Vec<BvhNode>,
    pub prim_indices: Vec<u32>,
}

const NUM_BINS: usize = 8;
const LEAF_THRESHOLD: usize = 4;

impl Bvh {
    /// Build over N primitives described by their AABBs and centroids.
    pub fn build(prim_aabbs: &[BvhAabb], prim_centroids: &[Vec3A]) -> Self {
        let n = prim_aabbs.len();
        if n == 0 {
            return Bvh {
                nodes: Vec::new(),
                prim_indices: Vec::new(),
            };
        }

        let mut nodes = Vec::with_capacity(2 * n);
        let mut prim_indices: Vec<u32> = (0..n as u32).collect();

        let root_aabb = prim_aabbs.iter().fold(BvhAabb::empty(), |a, &b| a.union(b));
        nodes.push(BvhNode {
            aabb_min: root_aabb.min,
            aabb_max: root_aabb.max,
            left_or_prim: 0,
            prim_count: n as u32,
        });

        subdivide(0, &mut nodes, &mut prim_indices, prim_aabbs, prim_centroids);
        Bvh {
            nodes,
            prim_indices,
        }
    }

    pub fn intersect(
        &self,
        origin: Vec3A,
        inv_dir: Vec3A,
        mut test: impl FnMut(u32) -> Option<f32>,
    ) -> Option<(f32, u32)> {
        if self.nodes.is_empty() {
            return None;
        }

        let mut best_t = f32::MAX;
        let mut best_prim = None;

        // 64-deep stack handles trees up to ~10M primitives
        let mut stack = [0u32; 64];
        let mut sp = 0usize;
        stack[sp] = 0;
        sp += 1;

        while sp > 0 {
            sp -= 1;
            let node = self.nodes[stack[sp] as usize];

            match node.aabb().ray_intersect(origin, inv_dir) {
                None => continue,
                Some(t) if t >= best_t => continue,
                _ => {}
            }

            if node.is_leaf() {
                let s = node.left_or_prim as usize;
                for &pi in &self.prim_indices[s..s + node.prim_count as usize] {
                    if let Some(t) = test(pi) {
                        if t < best_t {
                            best_t = t;
                            best_prim = Some(pi);
                        }
                    }
                }
            } else {
                // Push farther child first — nearer child popped first
                let left = node.left_or_prim;
                let right = left + 1;
                if sp + 1 < 64 {
                    stack[sp] = right;
                    sp += 1;
                    stack[sp] = left;
                    sp += 1;
                }
            }
        }

        best_prim.map(|p| (best_t, p))
    }
}

fn subdivide(
    node_idx: usize,
    nodes: &mut Vec<BvhNode>,
    prim_indices: &mut Vec<u32>,
    prim_aabbs: &[BvhAabb],
    prim_centroids: &[Vec3A],
) {
    let node = nodes[node_idx];
    let count = node.prim_count as usize;
    let start = node.left_or_prim as usize;

    if count <= LEAF_THRESHOLD {
        return;
    }

    let centroid_aabb = prim_indices[start..start + count]
        .iter()
        .fold(BvhAabb::empty(), |a, &i| {
            a.expand(prim_centroids[i as usize])
        });

    let parent_sa = node.aabb().surface_area();
    let no_split_cost = count as f32;
    let mut best_cost = f32::MAX;
    let mut best_axis = 0usize;
    let mut best_bin = 0usize;

    for axis in 0..3usize {
        let extent = centroid_aabb.max[axis] - centroid_aabb.min[axis];
        if extent < 1e-6 {
            continue;
        }

        let mut bin_aabbs = [BvhAabb::empty(); NUM_BINS];
        let mut bin_counts = [0u32; NUM_BINS];

        for &pi in &prim_indices[start..start + count] {
            let c = prim_centroids[pi as usize][axis];
            let b = (((c - centroid_aabb.min[axis]) / extent) * NUM_BINS as f32)
                .clamp(0.0, (NUM_BINS - 1) as f32) as usize;
            bin_aabbs[b] = bin_aabbs[b].union(prim_aabbs[pi as usize]);
            bin_counts[b] += 1;
        }

        // Left-prefix sweep
        let mut l_aabb = [BvhAabb::empty(); NUM_BINS - 1];
        let mut l_count = [0u32; NUM_BINS - 1];
        let mut acc_a = BvhAabb::empty();
        let mut acc_n = 0u32;
        for i in 0..NUM_BINS - 1 {
            acc_a = acc_a.union(bin_aabbs[i]);
            acc_n += bin_counts[i];
            l_aabb[i] = acc_a;
            l_count[i] = acc_n;
        }

        // Right-prefix sweep
        let mut r_aabb = [BvhAabb::empty(); NUM_BINS - 1];
        let mut r_count = [0u32; NUM_BINS - 1];
        acc_a = BvhAabb::empty();
        acc_n = 0;
        for i in (0..NUM_BINS - 1).rev() {
            acc_a = acc_a.union(bin_aabbs[i + 1]);
            acc_n += bin_counts[i + 1];
            r_aabb[i] = acc_a;
            r_count[i] = acc_n;
        }

        for i in 0..NUM_BINS - 1 {
            if l_count[i] == 0 || r_count[i] == 0 {
                continue;
            }
            let cost = (l_count[i] as f32 * l_aabb[i].surface_area()
                + r_count[i] as f32 * r_aabb[i].surface_area())
                / parent_sa;
            if cost < best_cost {
                best_cost = cost;
                best_axis = axis;
                best_bin = i;
            }
        }
    }

    if best_cost >= no_split_cost {
        return; // leaf wins
    }

    // Lomuto partition
    let extent = centroid_aabb.max[best_axis] - centroid_aabb.min[best_axis];
    let slice = &mut prim_indices[start..start + count];
    let mut split = 0usize;
    for j in 0..count {
        let c = prim_centroids[slice[j] as usize][best_axis];
        let b = (((c - centroid_aabb.min[best_axis]) / extent) * NUM_BINS as f32)
            .clamp(0.0, (NUM_BINS - 1) as f32) as usize;
        if b <= best_bin {
            slice.swap(split, j);
            split += 1;
        }
    }
    if split == 0 || split == count {
        split = count / 2;
    }

    let left_idx = nodes.len();
    let left_aabb = rebuild_aabb(&prim_indices[start..start + split], prim_aabbs);
    let right_aabb = rebuild_aabb(&prim_indices[start + split..start + count], prim_aabbs);

    nodes.push(BvhNode {
        aabb_min: left_aabb.min,
        aabb_max: left_aabb.max,
        left_or_prim: start as u32,
        prim_count: split as u32,
    });
    nodes.push(BvhNode {
        aabb_min: right_aabb.min,
        aabb_max: right_aabb.max,
        left_or_prim: (start + split) as u32,
        prim_count: (count - split) as u32,
    });

    nodes[node_idx].left_or_prim = left_idx as u32;
    nodes[node_idx].prim_count = 0;

    subdivide(left_idx, nodes, prim_indices, prim_aabbs, prim_centroids);
    subdivide(
        left_idx + 1,
        nodes,
        prim_indices,
        prim_aabbs,
        prim_centroids,
    );
}

#[inline]
fn rebuild_aabb(indices: &[u32], aabbs: &[BvhAabb]) -> BvhAabb {
    indices
        .iter()
        .fold(BvhAabb::empty(), |a, &i| a.union(aabbs[i as usize]))
}
