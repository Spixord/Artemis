import { Routes } from '@angular/router';
import { HomeComponent } from '@core/components/home/home.component';

export const routes: Routes = [
  { path: 'scene/:id', component: HomeComponent },
  {
    path: '',
    loadChildren: () =>
      import('./dashboard/dashboard.module').then((m) => m.DashboardModule),
  },
];
