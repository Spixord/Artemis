import { test, expect } from '@playwright/test';
import { SceneTestHelpers } from '@helpers/scene-test-helpers';

test.describe('3D Editor Core Visual Tests', () => {
  let sceneHelpers: SceneTestHelpers;

  test.beforeEach(async ({ page }) => {
    sceneHelpers = new SceneTestHelpers(page);
    await page.goto('/');
    await sceneHelpers.setStandardViewport();
    await sceneHelpers.disableAnimations();
    await sceneHelpers.waitForSceneReady();
    await sceneHelpers.resetCamera();
  });

  test('should display empty scene with grid', async () => {
    await sceneHelpers.takeCanvasScreenshot('empty-scene-with-grid');
  });

  // CONSOLIDATED: Test model loading + selection in one comprehensive test
  test('should load model and handle selection', async () => {
    // Load model (covers basic model loading functionality)
    await sceneHelpers.uploadModel('dagger.glb');
    await sceneHelpers.setCameraPosition(10, 5, 10);
    await sceneHelpers.takeCanvasScreenshot('dagger-model-loaded');

    // Test selection on the same loaded model
    await sceneHelpers.selectObject();
    await sceneHelpers.takeCanvasScreenshot('object-selected-highlight');

    // Verify object is actually in scene
    const stats = await sceneHelpers.getSceneStats();
    expect(stats.objects).toBeGreaterThan(3);
  });

  // PARAMETRIZED: Test multiple formats efficiently
  [
    { file: 'dagger.fbx', camera: [8, 6, 8], name: 'fbx' },
    { file: 'dagger.obj', camera: [12, 4, 12], name: 'obj' },
  ].forEach(({ file, camera, name }) => {
    test(`should load ${name.toUpperCase()} format`, async () => {
      await sceneHelpers.uploadModel(file);
      await sceneHelpers.setCameraPosition(camera[0], camera[1], camera[2]);
      await sceneHelpers.takeCanvasScreenshot(`dagger-${name}-loaded`);
    });
  });

  // COMBINED: Multiple models + scene management
  test('should handle multiple models and scene clearing', async () => {
    // Load multiple models
    await sceneHelpers.uploadModel('dagger.glb');
    await sceneHelpers.uploadModel('cube.obj');
    await sceneHelpers.setCameraPosition(15, 8, 15);

    let stats = await sceneHelpers.getSceneStats();
    expect(stats.objects).toBeGreaterThan(3);
    await sceneHelpers.takeCanvasScreenshot('multiple-models-scene');

    // Test scene clearing on the same scene
    await sceneHelpers.clearScene();
    stats = await sceneHelpers.getSceneStats();
    expect(stats.objects).toBeLessThanOrEqual(3);
    await sceneHelpers.takeCanvasScreenshot('scene-cleared');
  });
});

test.describe('3D Editor Camera System', () => {
  let sceneHelpers: SceneTestHelpers;

  test.beforeEach(async ({ page }) => {
    sceneHelpers = new SceneTestHelpers(page);
    await page.goto('/');
    await sceneHelpers.setStandardViewport();
    await sceneHelpers.disableAnimations();
    await sceneHelpers.waitForSceneReady();
    // Load model once for all camera tests
    await sceneHelpers.uploadModel('dagger.glb');
  });

  // PARAMETRIZED: Test all camera angles in one test
  test('should render from multiple camera angles', async () => {
    const cameraPositions = [
      { pos: [0, 0, 10], name: 'front-view' },
      { pos: [10, 0, 0], name: 'side-view' },
      { pos: [0, 10, 0], name: 'top-view' },
      { pos: [7, 7, 7], name: 'isometric-view' },
    ];

    for (const { pos, name } of cameraPositions) {
      await sceneHelpers.setCameraPosition(pos[0], pos[1], pos[2]);
      await sceneHelpers.takeCanvasScreenshot(`dagger-${name}`);
    }
  });
});

test.describe('3D Editor Reliability', () => {
  let sceneHelpers: SceneTestHelpers;

  test.beforeEach(async ({ page }) => {
    sceneHelpers = new SceneTestHelpers(page);
    await page.goto('/');
    await sceneHelpers.setStandardViewport();
    await sceneHelpers.disableAnimations();
    await sceneHelpers.waitForSceneReady();
  });

  test('should maintain consistency across browser refreshes', async ({
    page,
  }) => {
    await sceneHelpers.uploadModel('dagger.glb');
    await sceneHelpers.setCameraPosition(10, 5, 10);
    await sceneHelpers.takeCanvasScreenshot('before-refresh');

    // Refresh and verify consistency
    await page.reload();
    await sceneHelpers.waitForSceneReady();
    await sceneHelpers.uploadModel('dagger.glb');
    await sceneHelpers.setCameraPosition(10, 5, 10);
    await sceneHelpers.takeCanvasScreenshot('after-refresh');
  });

  test('should load models within performance thresholds', async () => {
    const startTime = Date.now();
    await sceneHelpers.uploadModel('dagger.glb');
    const loadTime = Date.now() - startTime;

    expect(loadTime).toBeLessThan(5000);

    const stats = await sceneHelpers.getSceneStats();
    expect(stats.triangles).toBeGreaterThan(0);
  });
});
