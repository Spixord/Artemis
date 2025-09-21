import * as THREE from 'three';

export function computeSceneStatistics(scene: THREE.Scene) {
  let totalVertices = 0;
  let totalTriangles = 0;
  let meshCount = 0;

  scene.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const mesh = obj as THREE.Mesh;
      meshCount++;
      const geom = mesh.geometry;
      if (geom) {
        const posAttr = geom.getAttribute('position') as
          | THREE.BufferAttribute
          | undefined;
        if (posAttr) {
          totalVertices += posAttr.count;
        }
        const index = geom.index;
        if (index) totalTriangles += index.count / 3;
        else if (posAttr) totalTriangles += posAttr.count / 3;
      }
    }
  });

  return { totalVertices, totalTriangles, meshCount };
}

export function buildNodeMap(scene: THREE.Scene): Map<string, THREE.Object3D> {
  const map = new Map<string, THREE.Object3D>();
  scene.traverse((obj) => {
    if (!obj.uuid) return;
    map.set(obj.uuid, obj);
  });
  return map;
}
