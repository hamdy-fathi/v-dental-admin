import { Routes } from '@angular/router';
import { RoleGuard } from '@shared';

/** Same roles as the Services menu entry and the backend's clinic-services endpoints. */
const EDITORS = ['CEO', 'CONTENT_MANAGER', 'SUPER_ADMIN', 'SYSTEM_ADMIN'];

export const servicesRoutes: Routes = [
  {
    path: 'services',
    loadComponent: () => import('./service-list/service-list.component'),
    title: 'Services',
    canActivate: [RoleGuard],
    data: { roles: { index: EDITORS, redirectTo: '403' } },
  },
  {
    path: 'services/new',
    loadComponent: () => import('./service-edit/service-edit.component'),
    title: 'New service',
    canActivate: [RoleGuard],
    data: { roles: { index: EDITORS, redirectTo: '403' } },
  },
  {
    path: 'services/:id',
    loadComponent: () => import('./service-edit/service-edit.component'),
    title: 'Edit service',
    canActivate: [RoleGuard],
    data: { roles: { index: EDITORS, redirectTo: '403' } },
  },
];
