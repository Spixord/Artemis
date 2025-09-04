import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Output,
  signal,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [NgIcon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.css'],
})
export class TopbarComponent {
  open = signal(false);
  @Output() create = new EventEmitter<'scene' | 'project' | 'asset'>();

  constructor(private el: ElementRef<HTMLElement>) {}

  toggle(event: MouseEvent) {
    event.stopPropagation();
    this.open.set(!this.open());
  }

  select(kind: 'scene' | 'project' | 'asset') {
    this.create.emit(kind);
    this.open.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(event: MouseEvent) {
    if (!this.el.nativeElement.contains(event.target as Node))
      this.open.set(false);
  }
}
