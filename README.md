<div align="center">

# AML Data Collection Portal

**A survey portal for anti-money-laundering supervision.**<br>
Supervised banks submit their periodic AML/CFT risk return through forms generated from a JSON schema.
The supervisor reviews each return, sees risk scores per institution and compares them with the previous period.

[![CI](https://github.com/vladimirmilivojevic-creator/aml-data-collection-portal/actions/workflows/ci.yml/badge.svg)](https://github.com/vladimirmilivojevic-creator/aml-data-collection-portal/actions/workflows/ci.yml)
![Backend coverage](https://img.shields.io/badge/backend%20coverage-99%25-brightgreen)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.165-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-JSONB-4169E1?logo=postgresql&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-21-DD0031?logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Chart.js](https://img.shields.io/badge/Chart.js-4.6-FF6384?logo=chartdotjs&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-e2e-2EAD33?logo=playwright&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

### [▶ Open the live demo](https://aml-data-collection-portal.vercel.app)

[API docs (Swagger)](https://aml-data-collection-portal-api.vercel.app/api/docs) · [How it works](#how-it-works) · [Run it locally](#run-locally)

<img src="docs/demo.gif" alt="A bank fixes the flagged answers and submits its return; the supervisor reviews it on the risk dashboard and accepts it" width="960">

</div>

## Try it in 30 seconds

No sign-up. The login page has one button per demo account (password for all of them: `demo1234`).

| Log in as | Role | What to try |
| --- | --- | --- |
| **Lukas Gruber** | MLRO of Danube Commercial Bank (form filler) | The draft has an error: the customer split does not add up. Fix it, fill in the missing training figure and submit. |
| **Sophie Mayr** | MLRO of Alpenland Savings Bank (form filler) | The supervisor returned this return with a comment. Switch the form to **DE**, check the flagged PEP figure, resubmit. |
| **Anna Berger** | Supervisor | Dashboard with eight banks: who has not submitted, who is riskiest, what changed since last period. Open a return, accept it or send it back; export CSV and PDF. |

> [!NOTE]
> The demo runs on free tiers. If nobody used it for a while, the first request can take a few seconds while the database wakes up; the login page says *Waking up the free demo database* until the API answers.
> Anyone can change the demo data. The supervisor dashboard has a **Reset demo data** button.

## Highlights

<table>
<tr>
<td width="33%" valign="top"><b>Forms from a JSON schema</b><br>Sections, number / percent / select / yes-no / text questions, conditional questions and table questions are defined in <a href="backend/app/survey_schema.json"><code>survey_schema.json</code></a>. Angular renders the form from it; no form is hand-coded.</td>
<td width="33%" valign="top"><b>Same validation in browser and API</b><br>Required answers, limits and cross-field rules (sums, column sums, "A ≤ B") run live in the form and again on submit. A shared contract file is tested by both <b>pytest</b> and <b>Vitest</b>, so the two cannot drift apart.</td>
<td width="33%" valign="top"><b>Draft → submit → review</b><br>Drafts may be incomplete. Submitting checks every rule and scores the return. The supervisor accepts it or returns it with a comment. Every step is kept in a history.</td>
</tr>
<tr>
<td valign="top"><b>Risk scores per institution</b><br>Indicators (high-risk customers, PEP share, cash intensity, alert backlog…) are scored 1–4 against thresholds and combined into inherent risk, control weakness and residual risk.</td>
<td valign="top"><b>Period-over-period comparison</b><br>Charts compare each bank with the previous period; answers that changed by 50 % or more are flagged for the form filler and the reviewer. CSV and PDF exports.</td>
<td valign="top"><b>Tested and checked on every push</b><br>71 backend tests on PostgreSQL (99 % coverage), 32 Angular unit tests, 7 Playwright end-to-end journeys, lint, type check, format check, migration check and Docker build in CI.</td>
</tr>
</table>

| Bank: filling in the return | Supervisor: risk overview |
| --- | --- |
| ![Return form with a validation message and last period's values](docs/screenshots/return-form.png) | ![Dashboard with KPIs, residual risk per bank and the inherent risk against controls chart](docs/screenshots/dashboard.png) |
| **Supervisor: reviewing one return** | **Login with demo accounts** |
| ![Review page with risk scores, trend chart and indicator table](docs/screenshots/review.png) | ![Login page with one button per demo account](docs/screenshots/login.png) |

## How it works

```mermaid
flowchart LR
    browser["Browser<br/>Angular 21 app"] -- "/api/* on the same origin" --> web["Vercel static hosting<br/>rewrites /api"]
    web --> api["FastAPI<br/>Vercel Function, Frankfurt"]
    api -- "SQLAlchemy 2 async + asyncpg" --> db[("PostgreSQL<br/>Neon, Frankfurt")]
    api -. "reads" .-> schema["survey_schema.json<br/>questions, rules, indicators"]
```

The browser only ever talks to its own origin under `/api`: the Angular dev server proxies it locally, nginx in Docker, a rewrite on Vercel. There is no CORS configuration to get wrong.

**Submitting a return**

```mermaid
sequenceDiagram
    actor Bank as Form filler (bank)
    participant UI as Angular form
    participant API as FastAPI
    participant DB as PostgreSQL
    actor Sup as Supervisor

    Bank->>UI: types answers, pastes a table from Excel
    UI->>UI: validate() on every change (same rules as the API)
    Bank->>UI: Save draft
    UI->>API: PUT /api/submissions/{id}/answers {answers, version}
    API->>DB: UPDATE … WHERE version = :version
    API-->>UI: 200, or 409 if someone else saved first
    Bank->>UI: Submit to supervisor
    UI->>API: POST /api/submissions/{id}/submit
    API->>API: validate(final=true), then score_submission()
    API->>DB: store answers, scores and a "submitted" event
    API-->>UI: 200 (or 422 with the list of problems)
    Sup->>API: GET /api/analytics/periods/{id}
    Sup->>API: POST /api/submissions/{id}/review {accept | return, comment}
```

**Statuses**

```mermaid
stateDiagram-v2
    [*] --> draft: bank opens the period
    draft --> submitted: submit (all rules pass)
    submitted --> accepted: supervisor accepts
    submitted --> returned: supervisor returns with a comment
    returned --> submitted: bank corrects and resubmits
    accepted --> [*]
```

## Domain and scoring

The terms follow AML supervision: a **supervisory authority** collects a periodic **AML/CFT risk return** from **supervised institutions** (here: eight fictional Austrian banks). Each bank's **MLRO** fills it in for a **reporting period** (half-year) before a deadline.

The questionnaire (`AML-RISK-RETURN` v1, English and German) has three sections and 20 questions:

- **Customer base**: totals by risk rating, PEPs, non-residents and a table by customer type (natural persons, legal entities, trusts).
- **Products and channels**: cross-border volume, high-risk countries, cash, non-face-to-face onboarding and crypto-asset services (asked only if the bank offers them).
- **Controls**: transaction monitoring, alert backlog, overdue enhanced due diligence, STRs filed, training, last independent audit.

**Scoring, in 30 seconds.** Every indicator gets a score from 1 (low) to 4 (high): one point plus one for each threshold it crosses. For example, high-risk customers as a share of all customers: below 3 % scores 1, from 3 % 2, from 6 % 3 and from 10 % 4. Training completion works the other way round (higher is better).

```text
inherent risk  = weighted mean of the 8 exposure indicators      (1 low … 4 high)
controls       = weighted mean of the 5 control indicators       (1 strong … 4 weak)
residual risk  = (inherent risk + controls) / 2
band           = Low ≤ 1.75 < Medium-low ≤ 2.5 < Medium-high ≤ 3.25 < High
```

The thresholds and weights live in the schema next to the questions they measure, so changing the methodology means changing data, not code. Scores are stored with the submission when it is submitted, so later changes to the methodology do not rewrite history. **Banks never see their own scores**; only the supervisor does.

## Tech stack

| Layer | Technology |
| --- | --- |
| Frontend | Angular 21 (standalone components, signals, zoneless change detection, reactive forms, lazy-loaded routes), TypeScript 5.9, Chart.js 4 |
| API | Python 3.12, FastAPI, Pydantic v2, SQLAlchemy 2 (async), Alembic, PyJWT, bcrypt, fpdf2 |
| Database | PostgreSQL (JSONB for answers and the schema; version 16 in CI and Docker, Neon in the demo); SQLite for local development and fast tests |
| Tests | pytest + coverage (gate: 85 %), Vitest via `ng test`, Playwright |
| Quality | ruff (lint + format), ESLint with angular-eslint, Prettier, `tsc --noEmit`, `alembic check` |
| Delivery | GitHub Actions, Docker Compose (PostgreSQL + API + nginx), Vercel (static app + Python function), Neon (PostgreSQL) |

## API overview

Interactive docs: **[/api/docs](https://aml-data-collection-portal-api.vercel.app/api/docs)**. All endpoints except login and health need a bearer token.

| Method | Path | Who | What |
| --- | --- | --- | --- |
| `POST` | `/api/auth/login` | anyone | OAuth2 password form, returns a JWT |
| `GET` | `/api/auth/me` | any user | the logged-in user and institution |
| `GET` | `/api/periods` · `/api/surveys/{id}` | any user | reporting periods; questionnaire definition |
| `GET` | `/api/my/returns` | form filler | the bank's returns for all periods |
| `POST` | `/api/periods/{id}/submission` | form filler | open (or create) the bank's return for a period |
| `PUT` | `/api/submissions/{id}/answers` | form filler | save a draft with optimistic locking (`version`) |
| `POST` | `/api/submissions/{id}/submit` | form filler | final validation, scoring, status `submitted` |
| `GET` | `/api/submissions` | supervisor | list with filters (`period_id`, `status`) and paging |
| `GET` | `/api/submissions/{id}` · `…/history` | owner bank or supervisor | answers, issues, previous period; event history |
| `POST` | `/api/submissions/{id}/review` | supervisor | `accept` or `return` with a comment |
| `GET` | `/api/analytics/periods/{id}` | supervisor | status counts, scores per bank, change against the previous period |
| `GET` | `/api/analytics/institutions/{id}/trend` | supervisor | one bank's scores over all periods |
| `GET` | `/api/exports/periods/{id}/scores.csv` · `answers.csv` · `report.pdf` | supervisor | exports |
| `POST` | `/api/demo/reset` | supervisor | restore the demo data (demo mode only) |

Errors are plain HTTP: `401` without a valid token, `403` for the wrong role, `404` for another bank's return (so its existence is not revealed), `409` for an edit conflict or a closed period, `422` with a list of issues when a submission breaks a rule.

## Continuous integration

```mermaid
flowchart LR
    push(["push / pull request"]) --> backend["Backend<br/>ruff · alembic upgrade + check<br/>pytest on PostgreSQL 16"]
    push --> frontend["Frontend<br/>ESLint · tsc · Prettier<br/>Vitest · production build"]
    backend --> e2e["End-to-end<br/>Playwright: API + Angular"]
    frontend --> e2e
    backend --> docker["docker compose build"]
    frontend --> docker
```

Vercel deploys `main` after every push (a project is skipped when its folder did not change). The API build applies the Alembic migrations to the production database and adds the demo data if it is empty; preview deployments skip that step.

<a id="run-locally"></a>
<details>
<summary><b>Run locally</b> (Python 3.12+, Node 22; no Docker or database needed)</summary>

The API uses SQLite and creates its demo data on first start.

```bash
# API on http://localhost:8000 (docs at /api/docs)
cd backend
python -m venv .venv
source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
uvicorn app.main:app --reload

# Angular app on http://localhost:4200 (proxies /api to port 8000)
cd frontend
npm ci
npm start
```

Tests and checks:

```bash
cd backend && ruff check . && pytest              # SQLite by default; set DATABASE_URL to use PostgreSQL
cd frontend && npm run lint && npm run typecheck && npm test
cd frontend && npx playwright install chromium && npm run e2e   # starts API and app itself;
                                                                 # uses backend/.venv on Windows, set PYTHON elsewhere
```

The whole stack with PostgreSQL and nginx:

```bash
docker compose up --build     # then open http://localhost:8080
```

</details>

## Design decisions

- **One schema, two validators, one contract.** The questionnaire is data, not code. Python (`domain.py`) and TypeScript (`survey-engine.ts`) both implement its rules; [`shared/validation-cases.json`](shared/validation-cases.json) lists input answers and the exact issues expected, and both test suites run it.
- **Optimistic locking instead of record locks.** Several people at one bank can work on the same return. Each save sends the version it started from; a stale save gets `409` and a clear message instead of silently overwriting a colleague's work. An end-to-end test opens the return in two browsers to prove it.
- **The bank sees its data, not its rating.** Scores are removed from every response a form filler can get, and requesting another bank's return answers `404`, not `403`.
- **Scores are a snapshot.** They are calculated once, on submit, and stored with the return together with each indicator's value and score, so the supervisor sees exactly what was assessed.
- **SQL where SQL is better.** The change against the previous period comes from a `LAG()` window function in one query instead of a loop in Python.
- **Safe exports.** CSV cells that start with `=`, `+`, `-` or `@` are escaped so a spreadsheet does not run them as formulas.
- **A bug the deployment check found.** On the first deployment, opening `/` showed an empty page layout instead of the login page: a relative redirect inside the layout route never matched. It is now a function that sends each user to the start page of their role, and an end-to-end test visits `/` before and after login.

## Roadmap

- [x] JSON-schema forms with conditional questions, tables and Excel paste
- [x] Validation shared between browser and API, draft / submit / review workflow with history
- [x] Risk scoring, period comparison, charts, CSV and PDF export
- [x] CI with PostgreSQL, end-to-end tests and Docker build; live demo
- [ ] Upload of a whole return as an Excel file
- [ ] E-mail reminders before the deadline and when a return is sent back
- [ ] Two-factor login for supervisors
- [ ] A screen to edit thresholds and weights, with versioned methodologies
- [ ] German translation of the whole interface (today only the questionnaire is bilingual)

---

<div align="center">

Built by **Vladimir Milivojevic** · [GitHub](https://github.com/vladimirmilivojevic-creator) · MIT License

</div>
