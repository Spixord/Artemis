import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';

@Injectable({
  providedIn: 'root',
})
export class ShaderLoaderService {
  private readonly shaderCache = new Map<string, string>();
  private readonly http = inject(HttpClient);

  public async loadShader(path: string): Promise<string> {
    if (this.shaderCache.has(path)) {
      return this.shaderCache.get(path)!;
    }

    try {
      const shaderUrl = `./assets/shaders/${path}`;
      const shader = await firstValueFrom(
        this.http.get(shaderUrl, {
          responseType: 'text',
        }),
      );

      this.shaderCache.set(path, shader);
      return shader;
    } catch (error) {
      console.error(`Failed to load shader: ${path}`, error);
      throw error;
    }
  }
}
