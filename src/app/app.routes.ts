import { Routes } from '@angular/router';
import { QueryTabHostComponent } from './tabs/query-tab-host.component';

export const routes: Routes = [
  { path: '', redirectTo: 'querybuilder', pathMatch: 'full' },
  { path: 'querybuilder', component: QueryTabHostComponent },
  { path: '**', redirectTo: 'querybuilder', pathMatch: 'full' }
];
