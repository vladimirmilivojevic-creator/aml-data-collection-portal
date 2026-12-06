import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import {
  Answers,
  HistoryEvent,
  InstitutionTrend,
  MyReturn,
  Period,
  PeriodOverview,
  Submission,
  SubmissionSummary,
  Survey,
  User,
} from './models';

/** Typed client for the FastAPI backend. Every call goes to /api on the same origin
 *  (dev server proxy locally, a rewrite on Vercel, nginx in Docker), so there is no CORS. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api';

  health(): Observable<{ status: string }> {
    return this.http.get<{ status: string }>(`${this.base}/health`);
  }

  login(email: string, password: string): Observable<string> {
    const form = new HttpParams().set('username', email).set('password', password);
    return this.http
      .post<{ access_token: string }>(`${this.base}/auth/login`, form)
      .pipe(map((token) => token.access_token));
  }

  me(): Observable<User> {
    return this.http.get<User>(`${this.base}/auth/me`);
  }

  periods(): Observable<Period[]> {
    return this.http.get<Period[]>(`${this.base}/periods`);
  }

  survey(surveyId: number): Observable<Survey> {
    return this.http.get<Survey>(`${this.base}/surveys/${surveyId}`);
  }

  // --- Form filler ---

  myReturns(): Observable<MyReturn[]> {
    return this.http.get<MyReturn[]>(`${this.base}/my/returns`);
  }

  /** The institution's submission for a period; the API creates an empty draft on first access. */
  openReturn(periodId: number): Observable<Submission> {
    return this.http.post<Submission>(`${this.base}/periods/${periodId}/submission`, {});
  }

  saveAnswers(submissionId: number, answers: Answers, version: number): Observable<Submission> {
    return this.http.put<Submission>(`${this.base}/submissions/${submissionId}/answers`, {
      answers,
      version,
    });
  }

  submit(submissionId: number): Observable<Submission> {
    return this.http.post<Submission>(`${this.base}/submissions/${submissionId}/submit`, {});
  }

  // --- Supervisor ---

  submission(submissionId: number): Observable<Submission> {
    return this.http.get<Submission>(`${this.base}/submissions/${submissionId}`);
  }

  submissions(
    filter: { periodId?: number; status?: string } = {},
  ): Observable<SubmissionSummary[]> {
    let params = new HttpParams();
    if (filter.periodId) params = params.set('period_id', filter.periodId);
    if (filter.status) params = params.set('status', filter.status);
    return this.http.get<SubmissionSummary[]>(`${this.base}/submissions`, { params });
  }

  history(submissionId: number): Observable<HistoryEvent[]> {
    return this.http.get<HistoryEvent[]>(`${this.base}/submissions/${submissionId}/history`);
  }

  review(
    submissionId: number,
    decision: 'accept' | 'return',
    comment?: string,
  ): Observable<Submission> {
    return this.http.post<Submission>(`${this.base}/submissions/${submissionId}/review`, {
      decision,
      comment: comment || null,
    });
  }

  periodOverview(periodId: number): Observable<PeriodOverview> {
    return this.http.get<PeriodOverview>(`${this.base}/analytics/periods/${periodId}`);
  }

  institutionTrend(institutionId: number): Observable<InstitutionTrend> {
    return this.http.get<InstitutionTrend>(
      `${this.base}/analytics/institutions/${institutionId}/trend`,
    );
  }

  /** Exports need the auth header, so they are fetched as a Blob and saved by the browser. */
  download(periodId: number, file: 'scores.csv' | 'answers.csv' | 'report.pdf'): Observable<Blob> {
    return this.http.get(`${this.base}/exports/periods/${periodId}/${file}`, {
      responseType: 'blob',
    });
  }

  resetDemo(): Observable<void> {
    return this.http.post<void>(`${this.base}/demo/reset`, {});
  }
}
