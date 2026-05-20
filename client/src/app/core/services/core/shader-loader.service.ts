import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class ShaderLoaderService {
  private readonly basePath = './assets/shaders/';
  private shaderCache = new Map<string, string>();
  private http = inject(HttpClient);

  async load(path: string): Promise<string> {
    const key = `${this.basePath}${path}`;
    const cached = this.shaderCache.get(key);
    if (cached) {
      return cached;
    }

    try {
      const shader = await firstValueFrom(this.http.get(key, { responseType: 'text' }));
      this.shaderCache.set(key, shader);
      return shader;
    } catch (err) {
      console.error(`ShaderService failed to load ${key}`, err);
      throw err;
    }
  }

  clearCache(path?: string): void {
    if (path) {
      this.shaderCache.delete(`${this.basePath}${path}`);
    } else {
      this.shaderCache.clear();
    }
  }
}
