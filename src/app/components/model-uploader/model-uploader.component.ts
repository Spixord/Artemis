import { Component, inject } from '@angular/core';
import { ModelStorageService } from '../../services/model-storage.service';

@Component({
  selector: 'app-model-uploader',
  templateUrl: './model-uploader.component.html',
})
export class ModelUploaderComponent {
  private modelStorageService = inject(ModelStorageService);

  get supportedFormats(): string[] {
    return this.modelStorageService.getSupportedFormats();
  }

  get acceptFormats(): string {
    return this.supportedFormats.join(',');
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
