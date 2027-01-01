import {
  ApplicationConfig,
  inject,
  provideZoneChangeDetection,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import {
  HTTP_INTERCEPTORS,
  HttpClient,
  provideHttpClient,
  withInterceptorsFromDi,
  withXsrfConfiguration,
} from '@angular/common/http';

import { routes } from './app.routes';
import { ApiInterceptor } from '@app/core/api.interceptor';
import { ApolloClientOptions, InMemoryCache } from '@apollo/client/core';
import { provideApollo } from 'apollo-angular';
import { HttpLink } from 'apollo-angular/http';
import { provideNgIconLoader } from '@ng-icons/core';
import { firstValueFrom } from 'rxjs';

export function apolloClientFactory(): ApolloClientOptions<any> {
  const httpLink = inject(HttpLink);
  return {
    link: httpLink.create({
      uri: '/api/core/graphql/',
      withCredentials: true,
    }),
    cache: new InMemoryCache(),
    defaultOptions: {
      watchQuery: { fetchPolicy: 'cache-first' },
      query: { fetchPolicy: 'network-only' },
    },
    devtools: { enabled: true },
  };
}

const iconCache = new Map<string, Promise<string>>();

export function ngIconLoader(name: string): Promise<string> {
  if (!iconCache.has(name)) {
    const http = inject(HttpClient);
    const p = firstValueFrom(
      http.get(`/editor/assets/icons/${name}.svg`, { responseType: 'text' }),
    );
    iconCache.set(name, p);
  }
  return iconCache.get(name)!;
}

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),

    provideHttpClient(
      withXsrfConfiguration({
        cookieName: 'csrftoken',
        headerName: 'X-CSRFToken',
      }),
      withInterceptorsFromDi(),
    ),

    {
      provide: HTTP_INTERCEPTORS,
      useClass: ApiInterceptor,
      multi: true,
    },

    provideNgIconLoader(ngIconLoader),

    provideApollo(apolloClientFactory),
  ],
};
