import type { ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from '@app/app.component';
import { appConfig } from '@app/app.config';
import {APP_BASE_HREF} from '@angular/common';

let appRef: ApplicationRef | null = null;
let hostEl: HTMLElement | null = null;

export async function mount(container: HTMLElement): Promise<{ cleanup: () => Promise<void> }> {
  if (!container) throw new Error('mount requires container HTMLElement');

  // Clean up any existing instance
  if (appRef) {
    await unmount(container);
  }

  // Create app-root element inside the provided container
  hostEl = document.createElement('app-root');
  container.appendChild(hostEl);

  appRef = await bootstrapApplication(AppComponent, {
    providers: appConfig.providers,
  });

  return {
    cleanup: async () => {
      await unmount(container);
    }
  };
}

export async function unmount(container: HTMLElement): Promise<void> {
  if (appRef) {
    try {
      appRef.destroy();
    } catch (e) {
      console.warn('Error destroying Angular app:', e);
    }
    appRef = null;
  }

  if (hostEl && container.contains(hostEl)) {
    container.removeChild(hostEl);
  }
  hostEl = null;
}

export default mount;
