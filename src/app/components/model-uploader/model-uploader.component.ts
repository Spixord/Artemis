import { Component, inject, ElementRef, ViewChild } from '@angular/core';
import { ModelStorageService } from '@services/model-storage.service';

@Component({
  selector: 'app-model-uploader',
  templateUrl: './model-uploader.component.html',
})
export class ModelUploaderComponent {
  @ViewChild('fileInput', { static: true }) fileInput!: ElementRef<HTMLInputElement>;
  
  private modelStorageService = inject(ModelStorageService);

  get supportedFormats(): string[] {
    return this.modelStorageService.getSupportedFormats();
  }

  get acceptFormats(): string {
    return this.supportedFormats.join(',');
  }

  /**
   * Programmatically trigger file upload for specific format
   */
  triggerUpload(format?: string): void {
    if (format) {
      // Set accept attribute for specific format
      this.fileInput.nativeElement.accept = format;
    } else {
      // Reset to all supported formats
      this.fileInput.nativeElement.accept = this.acceptFormats;
    }
    this.fileInput.nativeElement.click();
  }

  /**
   * Trigger upload specifically for OBJ files
   */
  triggerObjUpload(): void {
    this.triggerUpload('.obj');
  }

  /**
   * Trigger upload specifically for glTF files
   */
  triggerGltfUpload(): void {
    this.triggerUpload('.gltf');
  }

  /**
   * Trigger upload specifically for GLB files
   */
  triggerGlbUpload(): void {
    this.triggerUpload('.glb');
  }

  /**
   * Trigger upload specifically for FBX files
   */
  triggerFbxUpload(): void {
    this.triggerUpload('.fbx');
  }

  /**
   * Trigger upload specifically for DAE files
   */
  triggerDaeUpload(): void {
    this.triggerUpload('.dae');
  }

  /**
   * Trigger upload specifically for 3DS files
   */
  trigger3dsUpload(): void {
    this.triggerUpload('.3ds');
  }

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (!file) return;

    if (!this.modelStorageService.isSupportedFormat(file.name)) {
      console.error(
        `Unsupported file format. Supported formats: ${this.supportedFormats.join(', ')}`,
      );
      alert(
        `Unsupported file format. Please select one of: ${this.supportedFormats.join(', ')}`,
      );
      return;
    }

    this.modelStorageService
      .handleFileUpload(file)
      .then(() => {
        console.log('3D model loaded successfully');
      })
      .catch((error) => {
        alert(`Error loading model: ${error}`);
      });
  }

  clearFileInput(event: any): void {
    event.target.value = '';
  }
}
