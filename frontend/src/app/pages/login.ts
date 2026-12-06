import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, timer } from 'rxjs';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth';

interface DemoAccount {
  email: string;
  who: string;
  role: string;
  story: string;
}

const DEMO_PASSWORD = 'demo1234';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class LoginPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly accounts: DemoAccount[] = [
    {
      email: 'supervisor@authority.demo',
      who: 'Anna Berger',
      role: 'Supervisor · AML supervision',
      story: 'Risk overview of 8 banks, period comparison, review returns, CSV and PDF export.',
    },
    {
      email: 'mlro@dcb.demo',
      who: 'Lukas Gruber',
      role: 'MLRO · Danube Commercial Bank',
      story: 'A draft return with validation errors to fix, then submit.',
    },
    {
      email: 'mlro@alp.demo',
      who: 'Sophie Mayr',
      role: 'MLRO · Alpenland Savings Bank',
      story: 'A return the supervisor sent back with a question.',
    },
  ];

  protected email = '';
  protected password = '';
  protected readonly busy = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly apiState = signal<'checking' | 'waking' | 'online' | 'offline'>('checking');
  protected readonly notice: string | null;

  constructor() {
    const reason = inject(ActivatedRoute).snapshot.queryParamMap.get('reason');
    this.notice =
      reason === 'expired'
        ? 'Your session ended. Please log in again.'
        : reason === 'reset'
          ? 'The demo data was reset. Please log in again.'
          : null;
  }

  ngOnInit(): void {
    const user = this.auth.user();
    if (user) {
      void this.router.navigateByUrl(this.auth.homeFor(user));
      return;
    }
    // The free database sleeps when idle; tell the visitor instead of showing a silent spinner.
    const slow = timer(1500).subscribe(() => {
      if (this.apiState() === 'checking') this.apiState.set('waking');
    });
    this.api
      .health()
      .pipe(finalize(() => slow.unsubscribe()))
      .subscribe({
        next: () => this.apiState.set('online'),
        error: () => this.apiState.set('offline'),
      });
  }

  protected loginAs(account: DemoAccount): void {
    this.signIn(account.email, DEMO_PASSWORD);
  }

  protected submitForm(): void {
    this.signIn(this.email, this.password);
  }

  private signIn(email: string, password: string): void {
    this.error.set(null);
    this.busy.set(email);
    this.auth
      .login(email, password)
      .pipe(finalize(() => this.busy.set(null)))
      .subscribe({
        next: (user) => void this.router.navigateByUrl(this.auth.homeFor(user)),
        error: (err) =>
          this.error.set(
            err.status === 401
              ? 'Incorrect email or password.'
              : 'The server is not reachable. Please try again in a moment.',
          ),
      });
  }
}
