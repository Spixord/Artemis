import { Routes } from '@angular/router';
import {HomeComponent} from './components/home/home.component';
import {PreviewComponent} from './components/preview/preview.component';


export const routes: Routes = [
  { path: 'home', component: HomeComponent },
  { path: '', redirectTo: '/home', pathMatch: 'full' },
  { path: 'preview', component: PreviewComponent },
];
