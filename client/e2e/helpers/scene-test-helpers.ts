import { expect, Locator, Page } from '@playwright/test';
import * as path from 'path';

interface SceneChild {
  userData?: {
    isUserAsset?: boolean;
  };
  geometry?: {
    index?: { count: number };
    attributes: { position: { count: number } };
  };
  children?: SceneChild[];
  traverse?: (callback: (child: SceneChild) => void) => void;
}

export class SceneTestHelpers {
  private page: Page;
  private canvasContainer: Locator;

  constructor(page: Page) {
    this.page = page;
    this.canvasContainer = page.locator('[data-testid="canvas-container"]');
  }

  /**
   * Wait for the 3D scene to be fully initialized
   */
  async waitForSceneReady(): Promise<void> {
    // Wait for canvas container to be visible
    await this.canvasContainer.waitFor({ state: 'visible' });

    // Wait for testing services to be exposed
    await this.page.waitForFunction(
      () => {
        return (window as any).testingServicesReady === true;
      },
      { timeout: 10000 },
    );

    // Wait for WebGL renderer to be initialized
    await this.page.waitForFunction(
      () => {
        const container = document.querySelector(
          '[data-testid="canvas-container"]',
        );
        const canvas = container?.querySelector('canvas');
        return canvas && canvas.width > 0 && canvas.height > 0;
      },
      { timeout: 10000 },
    );

    // Small delay to ensure rendering is complete
    await this.page.waitForTimeout(500);
  }

  /**
   * Upload a 3D model from fixtures
   */
  async uploadModel(filename: string): Promise<void> {
    const fileInput = this.page.locator('input[type="file"]');
    const filePath = path.resolve(__dirname, '../fixtures', filename);

    await fileInput.setInputFiles(filePath);

    // Wait for model to be processed and added to scene
    await this.page.waitForFunction(
      () => {
        const sceneCoreService = (window as any).sceneFacadeService
          ?.sceneCoreService;
        return (sceneCoreService?._scene?.children as SceneChild[])?.some(
          (child) => child.userData?.isUserAsset === true,
        );
      },
      { timeout: 15000 },
    );

    await this.waitForRenderComplete();
  }

  /**
   * Wait for rendering to complete and stabilize
   */
  async waitForRenderComplete(): Promise<void> {
    // Wait for any animations or loading to complete
    await this.page.waitForTimeout(1000);

    // Ensure no ongoing render loops are affecting the visual state
    await this.page.waitForFunction(() => {
      return document.readyState === 'complete';
    });
  }

  /**
   * Reset the camera to default position
   */
  async resetCamera(): Promise<void> {
    await this.page.evaluate(() => {
      const cameraControlsService = (window as any).cameraService;
      if (cameraControlsService?._controls) {
        cameraControlsService._controls.reset();
      }
    });
    await this.waitForRenderComplete();
  }

  /**
   * Set specific camera position for consistent screenshots
   */
  async setCameraPosition(x: number, y: number, z: number): Promise<void> {
    await this.page.evaluate(
      ([posX, posY, posZ]) => {
        const sceneFacadeService = (window as any).sceneFacadeService;
        if (sceneFacadeService?.camera) {
          sceneFacadeService.camera.position.set(posX, posY, posZ);
          sceneFacadeService.camera.lookAt(0, 0, 0);
          sceneFacadeService.camera.updateProjectionMatrix();
        }
      },
      [x, y, z],
    );
    await this.waitForRenderComplete();
  }

  /**
   * Clear all objects from scene
   */
  async clearScene(): Promise<void> {
    await this.page.evaluate(() => {
      const sceneCoreService = (window as any).sceneFacadeService
        ?.sceneCoreService;

      if (sceneCoreService?._scene) {
        const children = sceneCoreService._scene.children as SceneChild[];

        // Remove all non-essential objects OR objects marked as user models
        const objectsToRemove = children.filter(
          (child): boolean => child.userData?.isUserAsset === true,
        );

        objectsToRemove.forEach((obj) => {
          (sceneCoreService._scene as any).remove(obj);
        });
      }
    });

    await this.waitForRenderComplete();
  }

  /**
   * Select an object in the scene
   */
  async selectObject(objectName?: string): Promise<void> {
    if (objectName) {
      await this.page.evaluate((name) => {
        const sceneCoreService = (window as any).sceneFacadeService
          ?.sceneCoreService;
        const objectSelectionService = (window as any).sceneFacadeService
          ?.objectSelectionService;

        if (sceneCoreService?._scene && objectSelectionService) {
          const object = sceneCoreService._scene.getObjectByName(name);
          if (object) {
            objectSelectionService.selectObject(object);
          }
        }
      }, objectName);
    } else {
      // Click on canvas center to select something
      const canvasBounds = await this.canvasContainer.boundingBox();
      if (canvasBounds) {
        await this.page.mouse.click(
          canvasBounds.x + canvasBounds.width / 2,
          canvasBounds.y + canvasBounds.height / 2,
        );
      }
    }
    await this.waitForRenderComplete();
  }

  /**
   * Take a visual screenshot of the canvas
   */
  async takeCanvasScreenshot(name: string): Promise<void> {
    await this.waitForRenderComplete();
    await expect(this.canvasContainer).toHaveScreenshot(`${name}.png`);
  }

  /**
   * Get scene statistics for debugging
   */
  async getSceneStats(): Promise<{ objects: number; triangles: number }> {
    return await this.page.evaluate(() => {
      const sceneCoreService = (window as any).sceneFacadeService
        ?.sceneCoreService;
      const scene = sceneCoreService?._scene as SceneChild | undefined;

      if (!scene || typeof scene.traverse !== 'function') {
        return { objects: 0, triangles: 0 };
      }

      let triangles = 0;
      let objects = 0;

      scene.traverse((child) => {
        objects++;
        if (child.geometry) {
          if (child.geometry.index) {
            triangles += child.geometry.index.count / 3;
          } else {
            triangles += child.geometry.attributes.position.count / 3;
          }
        }
      });

      return { objects, triangles };
    });
  }

  /**
   * Wait for specific number of objects in scene
   */
  async waitForObjectCount(count: number, timeout = 10000): Promise<void> {
    await this.page.waitForFunction(
      (expectedCount) => {
        const sceneCoreService = (window as any).sceneFacadeService
          ?.sceneCoreService;
        return sceneCoreService?._scene?.children?.length === expectedCount;
      },
      count,
      { timeout },
    );
  }

  /**
   * Disable animations for consistent testing
   */
  async disableAnimations(): Promise<void> {
    await this.page.addStyleTag({
      content: `
        *, *::before, *::after {
          animation-duration: 0s !important;
          animation-delay: 0s !important;
          transition-duration: 0s !important;
          transition-delay: 0s !important;
        }
      `,
    });
  }

  /**
   * Set viewport to standard testing size
   */
  async setStandardViewport(): Promise<void> {
    await this.page.setViewportSize({ width: 1280, height: 720 });
  }
}
