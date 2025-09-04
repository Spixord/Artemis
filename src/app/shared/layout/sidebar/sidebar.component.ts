import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NgIcon } from '@ng-icons/core';

interface NavItem {
  label: string;
  icon?: string;
  badge?: number;
  path: string;
}

@Component({
  selector: 'app-sidebar',
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon],
})
export class SidebarComponent {
  navItems: NavItem[] = [
    { label: 'Home', icon: 'lucideHouse', path: '/home' },
    { label: 'Recents', path: '/recents' },
    { label: 'Folders', path: '/folders' },
    { label: 'Favorites', path: '/favorites' },
    { label: 'Bin', path: '/bin' },
  ];

  isActive(path: string): boolean {
    // later hook into Angular Router
    return false;
  }
}
