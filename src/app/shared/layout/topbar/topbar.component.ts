import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  HostListener,
  Output,
  signal,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { AuthService, UserProfile } from '@services/core/auth.service';
import { NgStyle } from '@angular/common';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [NgIcon, NgStyle, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topbar.component.html',
  styleUrls: ['./topbar.component.css'],
})
export class TopbarComponent {
  open = signal(false);
  @Output() create = new EventEmitter<
    'scene' | 'project' | 'folder' | 'asset'
  >();

  user = signal<UserProfile | null>(null);

  // computed helpers
  avatarUrl = computed(() => this.user()?.avatarUrl ?? null);
  initials = computed(() => {
    const u = this.user();
    if (!u) {
      return '';
    }
    if (u.firstName && u.lastName) {
      const f = u.firstName.trim();
      const l = u.lastName.trim();
      if (f && l) return (f[0] + l[0]).toUpperCase();
    }
    return u.id?.slice(0, 2).toUpperCase() ?? '';
  });

  gradient = computed(() => {
    const u = this.user();
    const seed = (u?.email ?? '').toString();
    return generateGradient(seed);
  });

  constructor(
    private el: ElementRef<HTMLElement>,
    private auth: AuthService,
  ) {
    // subscribe to auth user updates
    this.auth.currentUser$.subscribe((u) => this.user.set(u));
    void this.auth.me();
  }

  toggle(event: MouseEvent) {
    event.stopPropagation();
    this.open.set(!this.open());
  }

  select(kind: 'scene' | 'project' | 'folder' | 'asset') {
    this.create.emit(kind);
    this.open.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(event: MouseEvent) {
    if (!this.el.nativeElement.contains(event.target as Node))
      this.open.set(false);
  }

  onAvatarError() {
    // when the <img> errors, clear avatarUrl so template shows initials fallback
    const u = this.user();
    if (!u) return;
    this.user.set({ ...u, avatarUrl: null });
  }

  navigateTo(path: string) {
    // Emit event for the shell to catch
    const event = new CustomEvent('shell:navigate', { detail: path });
    window.dispatchEvent(event);
  }
}

export const generateGradient = (seed: string): string => {
  if (!seed) return 'linear-gradient(to right, #000000, #434343)';

  const gradients: string[] = [
    'linear-gradient(135deg, #0061ff, #5596ff)',
    'linear-gradient(135deg, #696eff, #9194ff)',
    'linear-gradient(135deg, #ff5858, #ffc8c8)',
    'linear-gradient(135deg, #30c67c, #82f4b1)',
    'linear-gradient(135deg, #d3321d, #ffcf67)',
  ];

  const hash: number = seed
    .split('')
    .reduce((acc, char) => char.charCodeAt(0) + ((acc << 5) - acc), 0);

  const index: number =
    ((hash % gradients.length) + gradients.length) % gradients.length;

  return gradients[index];
};
