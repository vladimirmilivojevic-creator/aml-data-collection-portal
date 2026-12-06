import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { Observable, catchError, switchMap, tap, throwError } from 'rxjs';

import { ApiService } from './api.service';
import { Role, User } from './models';

const TOKEN_KEY = 'aml.token';
const USER_KEY = 'aml.user';

/** Session state as signals. The token lives in sessionStorage, so closing the tab logs out. */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly token = signal<string | null>(sessionStorage.getItem(TOKEN_KEY));
  readonly user = signal<User | null>(readStoredUser());
  readonly isSupervisor = computed(() => this.user()?.role === 'supervisor');

  login(email: string, password: string): Observable<User> {
    return this.api.login(email, password).pipe(
      tap((token) => {
        sessionStorage.setItem(TOKEN_KEY, token);
        this.token.set(token);
      }),
      switchMap(() => this.api.me()),
      tap((user) => {
        sessionStorage.setItem(USER_KEY, JSON.stringify(user));
        this.user.set(user);
      }),
    );
  }

  logout(reason?: 'expired' | 'reset'): void {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    this.token.set(null);
    this.user.set(null);
    void this.router.navigate(['/login'], { queryParams: reason ? { reason } : {} });
  }

  homeFor(user: User): string {
    return user.role === 'supervisor' ? '/supervisor' : '/returns';
  }
}

function readStoredUser(): User | null {
  const stored = sessionStorage.getItem(USER_KEY);
  return stored ? (JSON.parse(stored) as User) : null;
}

/** Adds the bearer token to API calls; a 401 means the session ended, so go back to login. */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  const auth = inject(AuthService);
  const token = auth.token();
  const authorized = token
    ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : request;
  return next(authorized).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && token) auth.logout('expired');
      return throwError(() => error);
    }),
  );
};

/** Route guard: only the given role may open the page; others go to their own home page. */
export function roleGuard(role: Role): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const user = auth.user();
    if (!user) return router.createUrlTree(['/login']);
    return user.role === role ? true : router.createUrlTree([auth.homeFor(user)]);
  };
}
