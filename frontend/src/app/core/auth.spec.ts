import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree, provideRouter } from '@angular/router';

import { ApiService } from './api.service';
import { AuthService, authInterceptor, roleGuard } from './auth';
import { User } from './models';

const bank: User = {
  id: 2,
  email: 'mlro@dcb.demo',
  full_name: 'Lukas Gruber',
  role: 'form_filler',
  institution: { id: 1, code: 'DCB', name: 'Danube Commercial Bank', sector: 'bank' },
};

describe('authentication', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let api: ApiService;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    api = TestBed.inject(ApiService);
  });

  afterEach(() => http.verify());

  it('logs in with a form post, then loads and stores the user', () => {
    let loggedIn: User | undefined;
    auth.login('mlro@dcb.demo', 'demo1234').subscribe((user) => (loggedIn = user));

    const login = http.expectOne('/api/auth/login');
    expect(login.request.method).toBe('POST');
    expect(login.request.body.toString()).toBe('username=mlro@dcb.demo&password=demo1234');
    login.flush({ access_token: 'token-1', token_type: 'bearer' });

    const me = http.expectOne('/api/auth/me');
    expect(me.request.headers.get('Authorization')).toBe('Bearer token-1');
    me.flush(bank);

    expect(loggedIn).toEqual(bank);
    expect(auth.user()).toEqual(bank);
    expect(sessionStorage.getItem('aml.token')).toBe('token-1');
    expect(auth.isSupervisor()).toBe(false);
  });

  it('sends no Authorization header before login', () => {
    api.periods().subscribe();
    const request = http.expectOne('/api/periods');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush([]);
  });

  it('logs out and goes to the login page when the API answers 401', () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    auth.token.set('expired-token');
    auth.user.set(bank);

    api.periods().subscribe({ error: () => undefined });
    http.expectOne('/api/periods').flush({ detail: 'expired' }, { status: 401, statusText: '' });

    expect(auth.token()).toBeNull();
    expect(auth.user()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login'], { queryParams: { reason: 'expired' } });
  });

  it('sends the version with saved answers (optimistic locking)', () => {
    api.saveAnswers(7, { total: 1 }, 3).subscribe();
    const request = http.expectOne('/api/submissions/7/answers');
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ answers: { total: 1 }, version: 3 });
    request.flush({});
  });

  it('lets only the given role open a page', () => {
    const guard = (role: 'supervisor' | 'form_filler') =>
      TestBed.runInInjectionContext(() => roleGuard(role)({} as never, {} as never));

    expect((guard('form_filler') as UrlTree).toString()).toBe('/login');

    auth.user.set(bank);
    expect(guard('form_filler')).toBe(true);
    expect((guard('supervisor') as UrlTree).toString()).toBe('/returns');
  });
});
