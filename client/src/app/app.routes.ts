import { Routes } from '@angular/router';
import { HomeComponent } from '@core/components/home/home.component';
import { authGuard } from '@core/guards/auth.guard';

export const routes: Routes = [
    { path: 'scene/:id', component: HomeComponent, canActivate: [authGuard] },
    {
        path: 'settings',
        canActivate: [authGuard],
        loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent),
        children: [
            { path: '', pathMatch: 'full', redirectTo: 'shortcuts' },
            {
                path: 'shortcuts',
                loadComponent: () =>
                    import('./settings/keyboard-shortcuts/keyboard-shortcuts-settings.component').then(
                        (m) => m.KeyboardShortcutsSettingsComponent,
                    ),
            },
        ],
    },
    {
        path: '',
        loadChildren: () => import('./dashboard/dashboard.module').then((m) => m.DashboardModule),
    },
];
