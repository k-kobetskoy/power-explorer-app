import { Routes } from '@angular/router';
import { QueryBuilder } from './components/query-builder/query-builder.component';

export const routes: Routes = [
  { path: '', redirectTo: 'querybuilder', pathMatch: 'full' },
  { path: 'querybuilder', component: QueryBuilder },
  { path: '**', redirectTo: 'querybuilder', pathMatch: 'full' }
];
