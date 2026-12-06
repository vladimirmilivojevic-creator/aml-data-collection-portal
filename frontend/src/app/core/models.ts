// Types of the API responses. They mirror backend/app/schemas.py.

export type Lang = 'en' | 'de';
export type Text = Partial<Record<Lang, string>> & { en: string };

export type Role = 'supervisor' | 'form_filler';
export type Status = 'draft' | 'submitted' | 'returned' | 'accepted';
export type RowStatus = Status | 'not_started';

// --- Survey definition (the JSON schema that drives the form) ---

export type QuestionType =
  'integer' | 'number' | 'percent' | 'select' | 'boolean' | 'text' | 'table';

export interface Question {
  key: string;
  type: QuestionType;
  label: Text;
  help?: Text;
  required?: boolean;
  min?: number;
  max?: number;
  visibleIf?: { question: string; equals: unknown };
  options?: { value: string; label: Text }[];
  rows?: { key: string; label: Text }[];
  columns?: { key: string; label: Text }[];
}

export interface Section {
  key: string;
  title: Text;
  questions: Question[];
}

export type Rule =
  | { id: string; type: 'sum'; parts: string[]; equals: string; message: Text }
  | { id: string; type: 'column_sum'; table: string; column: string; equals: string; message: Text }
  | { id: string; type: 'lte'; left: string; right: string; message: Text };

export interface Indicator {
  key: string;
  group: 'inherent' | 'controls';
  label: Text;
  thresholds?: number[];
  higher_is_better?: boolean;
  weight: number;
  measure?: { type: 'ratio' | 'value' | 'choice'; question?: string };
}

export interface SurveyDefinition {
  code?: string;
  title?: Text;
  sections: Section[];
  rules: Rule[];
  indicators?: Indicator[];
  bands?: { max: number; label: string }[];
}

export type TableValue = Record<string, Record<string, number | null>>;
export type Answers = Record<string, unknown>;

export interface Issue {
  question: string | null;
  rule: string | null;
  code: string;
  message: Text;
}

// --- API resources ---

export interface Institution {
  id: number;
  code: string;
  name: string;
  sector: string;
}

export interface User {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  institution: Institution | null;
}

export interface Period {
  id: number;
  survey_id: number;
  label: string;
  starts_on: string;
  ends_on: string;
  deadline: string;
  is_open: boolean;
}

export interface Survey {
  id: number;
  code: string;
  version: number;
  title: string;
  definition: SurveyDefinition;
}

export interface IndicatorScore {
  key: string;
  group: 'inherent' | 'controls';
  value: number | string;
  score: number;
  weight: number;
}

export interface SubmissionSummary {
  id: number;
  period_id: number;
  period_label: string;
  institution: Institution;
  status: Status;
  inherent_risk: number | null;
  controls_score: number | null;
  residual_risk: number | null;
  risk_band: string | null;
  submitted_at: string | null;
  updated_at: string;
  version: number;
}

export interface Submission extends SubmissionSummary {
  answers: Answers;
  indicator_scores: IndicatorScore[] | null;
  review_comment: string | null;
  reviewed_at: string | null;
  issues: Issue[];
  previous: {
    period_label: string;
    answers: Answers;
    residual_risk: number | null;
    indicator_scores: IndicatorScore[] | null;
  } | null;
}

export interface MyReturn {
  period: Period;
  submission: SubmissionSummary | null;
}

export interface HistoryEvent {
  id: number;
  action: string;
  comment: string | null;
  created_at: string;
  user_name: string;
}

export interface InstitutionRow {
  institution: Institution;
  submission_id: number | null;
  status: RowStatus;
  inherent_risk: number | null;
  controls_score: number | null;
  residual_risk: number | null;
  risk_band: string | null;
  previous_residual: number | null;
  change: number | null;
}

export interface PeriodOverview {
  period: Period;
  previous_period: Period | null;
  status_counts: Record<RowStatus, number>;
  average_residual: number | null;
  previous_average_residual: number | null;
  institutions: InstitutionRow[];
}

export interface TrendPoint {
  period_label: string;
  inherent_risk: number;
  controls_score: number;
  residual_risk: number;
  risk_band: string;
  change: number | null;
}

export interface InstitutionTrend {
  institution: Institution;
  points: TrendPoint[];
}
