export type DashboardMetricValues = {
  totalPrograms: number;
  todayNewPrograms: number;
  todayClosingPrograms: number;
  closingWithin7DaysPrograms: number;
  aiAxPrograms: number;
  rndPrograms: number;
};

export type RecentProgram = {
  id: string;
  source: string;
  sourceName: string;
  sourceId: string;
  title: string;
  ministry: string | null;
  agency: string | null;
  target: string | null;
  region: string | null;
  category: string | null;
  applicationPeriod: string | null;
  startDate: string | null;
  endDate: string | null;
  publishedDate: string | null;
  deadlineLabel: string;
  deadlineTone: "open" | "urgent" | "closed" | "neutral";
  originalUrl: string;
};

export type DashboardSource = {
  code: string;
  name: string;
  owner: string;
  programCount: number;
  connected: boolean;
  lastSyncStatus: "success" | "partial" | "failed" | null;
  lastSyncStatusLabel: string;
  lastSyncLabel: string | null;
};

export type DashboardData = {
  asOfDateLabel: string;
  metrics: DashboardMetricValues;
  recentPrograms: RecentProgram[];
  sources: DashboardSource[];
};
