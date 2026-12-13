import { NgModule } from '@angular/core';
import { Routes, RouterModule } from '@angular/router';
import { QueryBuilder } from './components/query-builder/query-builder.component';

const routes: Routes = [
  { path: '', redirectTo: 'querybuilder', pathMatch: 'full' },
  { path: 'querybuilder', component: QueryBuilder },  
  { path: '**', redirectTo: 'querybuilder', pathMatch: 'full' }
];
@NgModule({
  imports: [RouterModule.forRoot(routes, {
    initialNavigation: 'enabledNonBlocking'
  })],
  exports: [RouterModule]
})
export class AppRoutingModule { }