import { bootstrapApplication } from '@angular/platform-browser';
import { AppComponent } from '@app/app.component';
import { appConfig } from '@app/app.config';

// Only bootstrap if running standalone
const script = document.currentScript as HTMLScriptElement | null;
if (!script?.src?.includes('remoteEntry')) {
  bootstrapApplication(AppComponent, appConfig).catch((err) =>
    console.error('Bootstrap failed:', err)
  );
}
