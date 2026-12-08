import { Routes } from '@angular/router';

import { RoutesComponent } from './routes/routes.component';

export const routes: Routes = [
  { path: '', component: RoutesComponent },
  { path: 'routes', component: RoutesComponent },
  {
    path: 'directions/:route',
    loadComponent: () => import('./directions/directions.component').then(m => m.DirectionsComponent)
  },
  {
    path: 'stops/:route/:direction',
    loadComponent: () => import('./stops/stops.component').then(m => m.StopsComponent)
  },
  {
    path: 'arrivals/:route/:direction/:stopId/:stopName',
    loadComponent: () => import('./arrivals/arrivals.component').then(m => m.ArrivalsComponent)
  },
  {
    path: 'follow/:vehicleId',
    loadComponent: () => import('./follow-vehicle/follow-vehicle.component').then(m => m.FollowVehicleComponent)
  },
  {
    path: 'favorites',
    loadComponent: () => import('./favorites/favorites.component').then(m => m.FavoritesComponent)
  },
  {
    path: 'trips/new',
    loadComponent: () => import('./trip-builder/trip-builder.component').then(m => m.TripBuilderComponent)
  },
  {
    path: 'trip/:id/edit',
    loadComponent: () => import('./trip-builder/trip-builder.component').then(m => m.TripBuilderComponent)
  },
  {
    path: 'trip/:id',
    loadComponent: () => import('./trip/trip.component').then(m => m.TripComponent)
  },
  {
    path: 'train-stops/:routeId',
    loadComponent: () => import('./train-stops/train-stops.component').then(m => m.TrainStopsComponent)
  },
  {
    path: 'train-arrivals/:routeId/:stationId/:stationName',
    loadComponent: () => import('./train-arrivals/train-arrivals.component').then(m => m.TrainArrivalsComponent)
  },
  {
    path: 'train-follow/:runNumber',
    loadComponent: () => import('./train-follow/train-follow.component').then(m => m.TrainFollowComponent)
  },
  {
    path: 'holiday-train',
    loadComponent: () => import('./holiday-train/holiday-train.component').then(m => m.HolidayTrainComponent)
  },
  {
    path: 'alerts',
    loadComponent: () => import('./alerts/alerts.component').then(m => m.AlertsComponent)
  },
  {
    path: 'line-status',
    loadComponent: () => import('./line-status/line-status.component').then(m => m.LineStatusComponent)
  },
  {
    path: 'settings',
    loadComponent: () => import('./settings/settings.component').then(m => m.SettingsComponent)
  },
  { path: '**', redirectTo: '/routes' }
];
