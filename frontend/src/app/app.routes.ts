import { inject } from '@angular/core';
import { Routes } from '@angular/router';

import { AuthService, roleGuard } from './core/auth';
import { LoginPage } from './pages/login';
import { Shell } from './shared/shell';

// Pages are loaded on demand: a bank user never downloads the supervisor charts.
export const routes: Routes = [
  {
    // The start page depends on who is logged in.
    path: '',
    pathMatch: 'full',
    redirectTo: () => {
      const auth = inject(AuthService);
      const user = auth.user();
      return user ? auth.homeFor(user) : '/login';
    },
  },
  { path: 'login', component: LoginPage, title: 'Log in · AML Data Collection Portal' },
  {
    path: '',
    component: Shell,
    children: [
      {
        path: 'returns',
        canActivate: [roleGuard('form_filler')],
        children: [
          {
            path: '',
            title: 'My returns',
            loadComponent: () => import('./pages/returns').then((m) => m.ReturnsPage),
          },
          {
            path: ':periodId',
            title: 'Risk return',
            loadComponent: () => import('./pages/return-form').then((m) => m.ReturnFormPage),
          },
        ],
      },
      {
        path: 'supervisor',
        canActivate: [roleGuard('supervisor')],
        children: [
          {
            path: '',
            title: 'Risk overview',
            loadComponent: () => import('./pages/dashboard').then((m) => m.DashboardPage),
          },
          {
            path: 'submissions/:id',
            title: 'Review return',
            loadComponent: () => import('./pages/review').then((m) => m.ReviewPage),
          },
        ],
      },
    ],
  },
  { path: '**', redirectTo: 'login' },
];
