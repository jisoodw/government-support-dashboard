import { KstartupAdapter } from "../lib/sources/kstartup.ts";
import { requireServerEnv } from "./env.ts";

const PAGE_SIZE = 20;
const today = seoulDate(new Date());
const cutoff = subtractOneYear(today);
const adapter = new KstartupAdapter({
  serviceKey: requireServerEnv("KSTARTUP_API_KEY"),
});

const [current, recentClosedCandidates] = await Promise.all([
  adapter.fetchPrograms({ page: 1, pageSize: 1, recruiting: "Y" }),
  adapter.fetchPrograms({
    page: 1,
    pageSize: 1,
    recruiting: "N",
    receptionStartFrom: compactDate(cutoff),
    receptionEndTo: compactDate(today),
  }),
]);

const currentCount = current.pagination.totalCount;
const recentClosedCandidateCount = recentClosedCandidates.pagination.totalCount;

console.log(JSON.stringify({
  policy: "kstartup_limited_initial_sync",
  as_of: today,
  target_period: {
    current: "공식 rcrt_prgs_yn=Y 전체",
    recent_closed_candidate: `${cutoff}~${today} (접수 시작일 기준 API 후보군; normalize 후 종료일 재검증)`,
  },
  expected_records_before_client_validation: {
    current: currentCount,
    recent_closed_candidates: recentClosedCandidateCount,
    combined_upper_bound: currentCount + recentClosedCandidateCount,
  },
  expected_api_calls: {
    page_size: PAGE_SIZE,
    count_queries: 2,
    current_pages: Math.ceil(currentCount / PAGE_SIZE),
    recent_closed_candidate_pages: Math.ceil(recentClosedCandidateCount / PAGE_SIZE),
    initial_sync_total_including_count_queries:
      2 + Math.ceil(currentCount / PAGE_SIZE) +
      Math.ceil(recentClosedCandidateCount / PAGE_SIZE),
  },
  limitation:
    "공식 API에 접수 종료일 GTE 조건이 없어, 최근 12개월 종료 사업은 접수 시작일 GTE + 종료일 LTE 후보군을 받은 뒤 end_date로 재검증합니다. 12개월보다 먼저 시작해 최근 종료된 장기사업은 이 후보군에서 누락될 수 있습니다.",
}, null, 2));

function seoulDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function subtractOneYear(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const result = new Date(Date.UTC(year - 1, month - 1, day));
  return result.toISOString().slice(0, 10);
}

function compactDate(date: string): string {
  return date.replaceAll("-", "");
}
