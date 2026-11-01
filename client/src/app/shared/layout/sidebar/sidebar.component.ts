import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

type NavItem = {
    label: string;
    icon?: string;
    badge?: number;
    path: string;
};

@Component({
    selector: 'artemis-sidebar',
    templateUrl: './sidebar.component.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgIcon],
})
export class SidebarComponent {
    navItems: NavItem[] = [
        { label: 'Home', icon: 'lucideHouse', path: '/home' },
        { label: 'Recents', icon: 'lucideClock', path: '/recents' },
        { label: 'Folders', icon: 'lucideFolder', path: '/folders' },
        { label: 'Favorites', icon: 'lucideStar', path: '/favorites' },
        { label: 'Bin', icon: 'lucideTrash2', path: '/bin' },
    ];

    isActive(path: string): boolean {
        // later hook into Angular Router
        return false;
    }
}
