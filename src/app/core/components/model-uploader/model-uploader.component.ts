import { Component, ElementRef, inject, ViewChild } from '@angular/core';
import { ModelStorageService } from '@services/storage/model-storage.service';

@Component({
  selector: 'app-model-uploader',
  templateUrl: './model-uploader.component.html',
})
export class ModelUploaderComponent {
  @ViewChild('fileInput', { static: true })
  fileInput!: ElementRef<HTMLInputElement>;

  private readonly modelStorageService = inject(ModelStorageService);

  get supportedFormats(): string[] {
    return this.modelStorageService.getSupportedFormats();
  }

  get acceptFormats(): string {
    return this.supportedFormats.join(',');
  }

  triggerUpload(format?: string): void {
    if (format) {
      this.fileInput.nativeElement.accept = format;
    } else {
      this.fileInput.nativeElement.accept = this.acceptFormats;
    }
    this.fileInput.nativeElement.click();
  }

  triggerObjUpload(): void {
    this.triggerUpload('.obj');
  }

  triggerGltfUpload(): void {
    this.triggerUpload('.gltf');
  }

  triggerGlbUpload(): void {
    this.triggerUpload('.glb');
  }

  triggerFbxUpload(): void {
    this.triggerUpload('.fbx');
  }

  triggerDaeUpload(): void {
    this.triggerUpload('.dae');
  }

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (!file) return;

    if (!this.modelStorageService.isSupportedFormat(file.name)) {
      console.error(
        `Unsupported file format. Supported formats: ${this.supportedFormats.join(', ')}`,
      );
      return;
    }

    this.modelStorageService
      .handleFileUpload(file)
      .then(() => {})
      .catch((error) => {
        console.error(`Error loading model: ${error}`);
      });
  }

  clearFileInput(event: any): void {
    event.target.value = '';
  }
}
