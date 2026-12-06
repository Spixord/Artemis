import { Routes } from '@angular/router';
import { HomeComponent } from '@core/components/home/home.component';
import { authGuard } from '@core/guards/auth.guard';

export const routes: Routes = [
    { path: 'scene/:id', component: HomeComponent, canActivate: [authGuard] },
    {
        path: '',
        loadChildren: () => import('./dashboard/dashboard.module').then((m) => m.DashboardModule),
    },
];
