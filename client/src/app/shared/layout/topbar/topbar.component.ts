import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    EventEmitter,
    inject,
    Output,
    signal,
} from '@angular/core';
import { NgIcon } from '@ng-icons/core';
import { NgOptimizedImage, NgStyle } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AuthService, UserProfile } from '@services/core/auth.service';
import { ArtemisButtonComponent } from '@shared/components/button';

import {
    ArtemisDropdownComponent,
    ArtemisDropdownPanelDirective,
    ArtemisDropdownTriggerDirective,
} from '@shared/components/dropdown';
import { environment } from '../../../../environments/environment';
import { Router } from '@angular/router';

@Component({
    selector: 'artemis-topbar',
    standalone: true,
    imports: [
        NgIcon,
        NgStyle,
        NgOptimizedImage,
        ArtemisButtonComponent,
        ArtemisDropdownComponent,
        ArtemisDropdownPanelDirective,
        ArtemisDropdownTriggerDirective,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './topbar.component.html',
})
export class TopbarComponent {
    private readonly authService = inject(AuthService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly router = inject(Router);

    @Output()
    create = new EventEmitter<'scene' | 'project' | 'folder' | 'asset'>();

    readonly user = signal<UserProfile | null>(null);

    readonly avatarUrl = computed(() => this.user()?.avatarUrl ?? null);

    readonly initials = computed(() => {
        const user = this.user();

        if (!user) {
            return '';
        }

        if (user.firstName && user.lastName) {
            const first = user.firstName.trim();
            const last = user.lastName.trim();

            if (first && last) {
                return (first[0] + last[0]).toUpperCase();
            }
        }

        return user.id?.slice(0, 2).toUpperCase() ?? '';
    });

    readonly gradient = computed(() => {
        const email = this.user()?.email ?? '';
        return generateGradient(email);
    });

    constructor() {
        this.authService.currentUser$
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((user) => this.user.set(user));

        void this.authService.me();
    }

    select(kind: 'scene' | 'project' | 'folder' | 'asset'): void {
        this.create.emit(kind);
    }

    onAvatarError(): void {
        const user = this.user();

        if (!user) {
            return;
        }

        this.user.set({
            ...user,
            avatarUrl: null,
        });
    }

    openSettings(): void {
        void this.router.navigateByUrl('/settings');
    }

    navigateToLogin(): void {
        const loginUrl = new URL('/login', environment.spixordBaseUrl);
        window.location.assign(loginUrl.toString());
    }
}

export const generateGradient = (seed: string): string => {
    if (!seed) {
        return 'linear-gradient(to right, #000000, #434343)';
    }

    const gradients = [
        'linear-gradient(135deg, #0061ff, #5596ff)',
        'linear-gradient(135deg, #696eff, #9194ff)',
        'linear-gradient(135deg, #ff5858, #ffc8c8)',
        'linear-gradient(135deg, #30c67c, #82f4b1)',
        'linear-gradient(135deg, #d3321d, #ffcf67)',
    ];

    const hash = seed.split('').reduce(
        // eslint-disable-next-line no-bitwise
        (acc, char) => char.charCodeAt(0) + ((acc << 5) - acc),
        0,
    );

    const index = ((hash % gradients.length) + gradients.length) % gradients.length;

    return gradients[index];
};
