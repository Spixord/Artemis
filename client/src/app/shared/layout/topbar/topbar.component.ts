import {
    ChangeDetectionStrategy,
    Component,
    computed,
    ElementRef,
    EventEmitter,
    HostListener,
    inject,
    Output,
    signal,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { AuthService, UserProfile } from '@services/core/auth.service';
import { NgOptimizedImage, NgStyle } from '@angular/common';
import { ArtemisButtonComponent } from '@shared/components/button';

@Component({
    selector: 'artemis-topbar',
    standalone: true,
    imports: [NgIcon, NgStyle, ArtemisButtonComponent, NgOptimizedImage],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './topbar.component.html',
    styleUrls: ['./topbar.component.css'],
})
export class TopbarComponent {
    private readonly authService = inject(AuthService);
    private readonly elementRef = inject(ElementRef);

    readonly open = signal(false);
    @Output() create = new EventEmitter<'scene' | 'project' | 'folder' | 'asset'>();

    readonly user = signal<UserProfile | null>(null);

    // computed helpers
    readonly avatarUrl = computed(() => this.user()?.avatarUrl ?? null);
    readonly initials = computed(() => {
        const u = this.user();
        if (!u) {
            return '';
        }
        if (u.firstName && u.lastName) {
            const f = u.firstName.trim();
            const l = u.lastName.trim();
            if (f && l) {
                return (f[0] + l[0]).toUpperCase();
            }
        }
        return u.id?.slice(0, 2).toUpperCase() ?? '';
    });

    readonly gradient = computed(() => {
        const u = this.user();
        const seed = (u?.email ?? '').toString();
        return generateGradient(seed);
    });

    constructor() {
        // subscribe to auth user updates
        this.authService.currentUser$.subscribe((u) => this.user.set(u));
        void this.authService.me();
    }

    toggle(event: MouseEvent): void {
        event.stopPropagation();
        this.open.set(!this.open());
    }

    select(kind: 'scene' | 'project' | 'folder' | 'asset'): void {
        this.create.emit(kind);
        this.open.set(false);
    }

    @HostListener('document:click', ['$event'])
    onDocClick(event: MouseEvent): void {
        if (!this.elementRef.nativeElement.contains(event.target as Node)) {
            this.open.set(false);
        }
    }

    onAvatarError(): void {
        // when the <img> errors, clear avatarUrl so template shows initials fallback
        const u = this.user();
        if (!u) {
            return;
        }
        this.user.set({ ...u, avatarUrl: null });
    }

    navigateTo(path: string): void {
        // Emit event for the shell to catch
        const event = new CustomEvent('shell:navigate', { detail: path });
        window.dispatchEvent(event);
    }
}

export const generateGradient = (seed: string): string => {
    if (!seed) {
        return 'linear-gradient(to right, #000000, #434343)';
    }

    const gradients: string[] = [
        'linear-gradient(135deg, #0061ff, #5596ff)',
        'linear-gradient(135deg, #696eff, #9194ff)',
        'linear-gradient(135deg, #ff5858, #ffc8c8)',
        'linear-gradient(135deg, #30c67c, #82f4b1)',
        'linear-gradient(135deg, #d3321d, #ffcf67)',
    ];

    // eslint-disable-next-line no-bitwise
    const hash: number = seed.split('').reduce((acc, char) => char.charCodeAt(0) + ((acc << 5) - acc), 0);

    const index: number = ((hash % gradients.length) + gradients.length) % gradients.length;

    return gradients[index];
};
