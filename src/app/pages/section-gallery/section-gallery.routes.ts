import { Routes } from '@angular/router';

export const sectionGalleryRoutes: Routes = [
  {
    path: 'section-gallery',
    loadComponent: () => import('./section-gallery.component'),
  },
];
