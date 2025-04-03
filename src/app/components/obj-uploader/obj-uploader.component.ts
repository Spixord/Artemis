import { Component, inject } from '@angular/core';
import { ModelStorageService } from '../../services/model-storage.service';

@Component({
  selector: 'app-obj-uploader',
  templateUrl: './obj-uploader.component.html',
})
export class ObjUploaderComponent {
  private modelStorageService = inject(ModelStorageService);

  onFileSelected(event: any): void {
    const file = event.target.files[0];
    if (!file) return;

    this.modelStorageService
      .handleFileUpload(file)
      .then(() => {
        console.log('File processed successfully');
      })
      .catch((error) => {
        console.error('Error processing file:', error);
      });
  }
}
