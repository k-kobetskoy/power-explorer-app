import { Routes } from '@angular/router';
import { QueryBuilderComponent } from './components/query-builder/query-builder.component';

export const routes: Routes = [
  { path: '', redirectTo: 'querybuilder', pathMatch: 'full' },
  { path: 'querybuilder', component: QueryBuilderComponent },
  { path: '**', redirectTo: 'querybuilder', pathMatch: 'full' }
];
