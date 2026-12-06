import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '../core/auth';
import { LanguageService } from '../core/format';

/** Layout for signed-in pages: top bar with navigation, questionnaire language and logout. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <header class="topbar">
      <div class="inner">
        <a class="brand" [routerLink]="home()">
          <span class="logo" aria-hidden="true">◆</span>
          <span>AML Data Collection Portal</span>
        </a>
        <nav>
          @if (auth.isSupervisor()) {
            <a
              routerLink="/supervisor"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: false }"
              >Risk overview</a
            >
          } @else {
            <a routerLink="/returns" routerLinkActive="active">My returns</a>
          }
        </nav>
        <span class="spacer"></span>
        <div class="lang" role="group" aria-label="Questionnaire language">
          <button [class.on]="language.lang() === 'en'" (click)="language.set('en')">EN</button>
          <button [class.on]="language.lang() === 'de'" (click)="language.set('de')">DE</button>
        </div>
        @if (auth.user(); as user) {
          <div class="who">
            <strong>{{ user.full_name }}</strong>
            <span>{{ user.institution?.name ?? 'Supervisory authority' }}</span>
          </div>
        }
        <button class="logout" (click)="auth.logout()">Log out</button>
      </div>
    </header>
    <main>
      <router-outlet />
    </main>
  `,
  styles: `
    .topbar {
      background: var(--navy);
      color: #fff;
    }
    .inner {
      max-width: 1200px;
      margin: 0 auto;
      padding: 0.6rem 1.25rem;
      display: flex;
      align-items: center;
      gap: 1.25rem;
    }
    .brand {
      color: #fff;
      text-decoration: none;
      font-weight: 650;
      display: flex;
      gap: 0.5rem;
      align-items: center;
    }
    .logo {
      color: #5fd0c8;
    }
    nav a {
      color: #c9d6ea;
      text-decoration: none;
      padding: 0.3rem 0.6rem;
      border-radius: 6px;
    }
    nav a.active,
    nav a:hover {
      color: #fff;
      background: var(--navy-2);
    }
    .lang button {
      background: transparent;
      color: #c9d6ea;
      border-color: #33507a;
      padding: 0.15rem 0.5rem;
      font-size: 0.8rem;
    }
    .lang button.on {
      background: #fff;
      color: var(--navy);
    }
    .who {
      display: flex;
      flex-direction: column;
      font-size: 0.8rem;
      line-height: 1.2;
      text-align: right;
    }
    .who span {
      color: #c9d6ea;
    }
    .logout {
      background: transparent;
      color: #fff;
      border-color: #33507a;
    }
    .logout:hover:not(:disabled) {
      background: var(--navy-2);
    }
  `,
})
export class Shell {
  protected readonly auth = inject(AuthService);
  protected readonly language = inject(LanguageService);

  protected home(): string {
    const user = this.auth.user();
    return user ? this.auth.homeFor(user) : '/login';
  }
}
