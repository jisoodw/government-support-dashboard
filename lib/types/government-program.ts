/**
 * 특정 기관의 API 응답 형식에 종속되지 않는 공통 지원사업 모델입니다.
 * 날짜/시각은 DB의 date 또는 timestamptz를 직렬화한 ISO 문자열입니다.
 */
export interface GovernmentProgram {
  id: string;
  source: string;
  sourceId: string;
  title: string;
  category: string | null;
  ministry: string | null;
  agency: string | null;
  description: string | null;
  target: string | null;
  region: string | null;
  supportType: string | null;
  supportAmount: string | null;
  applicationMethod: string | null;
  contactInfo: string | null;
  startDate: string | null;
  endDate: string | null;
  publishedDate: string | null;
  sourceUpdatedDate: string | null;
  originalUrl: string;
  applicationUrl: string | null;
  originalText: string | null;
  rawApplicationPeriod: string | null;
  keywords: string[];
  isOngoing: boolean;
  createdAt: string;
  collectedAt: string;
  lastCollectedAt: string;
  dbUpdatedAt: string;
}

/**
 * Adapter가 DB 저장 전에 반환하는 공통 모델입니다.
 * id/createdAt/dbUpdatedAt은 DB가 생성하며, collectedAt은 Adapter 실행 시각입니다.
 */
export type NormalizedGovernmentProgram = Omit<
  GovernmentProgram,
  "id" | "createdAt" | "dbUpdatedAt"
>;

/** 기관에서 받은 원본 응답은 공통 모델 및 생성 데이터와 별도로 보존합니다. */
export interface GovernmentProgramRawPayload {
  programId: string;
  rawPayload: Record<string, unknown>;
  payloadHash: string | null;
  fetchedAt: string;
}

/** 규칙 기반 분류 결과입니다. 원본 API의 category 필드와 구분합니다. */
export interface ProgramClassification {
  programId: string;
  categories: string[];
  ruleVersion: string;
  classifiedAt: string;
}

/** 향후 AI가 생성하는 데이터입니다. 원본 공고 테이블에는 저장하지 않습니다. */
export interface ProgramAiAnalysis {
  programId: string;
  aiSummary: string | null;
  aiCategories: string[];
  aiKeywords: string[];
  aiScore: number | null;
  aiReason: string | null;
  modelProvider: string | null;
  modelName: string | null;
  aiAnalyzedAt: string | null;
}

export interface DashboardMetrics {
  totalPrograms: number;
  activePrograms: number;
  todayNewPrograms: number;
  todayClosingPrograms: number;
  closingWithin7DaysPrograms: number;
}
