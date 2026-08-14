import assert from "node:assert/strict";
import { requireServerEnv } from "./env.ts";
import {
  KstartupAdapter,
  htmlToPlainText,
  parseKstartupApplicationPeriod,
} from "../lib/sources/kstartup.ts";

const serviceKey = requireServerEnv("KSTARTUP_API_KEY");
const adapter = new KstartupAdapter({ serviceKey });
const result = await adapter.fetchPrograms({ page: 1, pageSize: 5 });

assert.equal(result.programs.length, 5, "실제 K-Startup 공고 5건이 필요합니다.");
assert.equal(result.rawRecords.length, 5, "공고 5건의 raw payload가 필요합니다.");
assert.equal(result.issues.length, 0, "첫 실제 공고 5건에 필수 필드 오류가 없어야 합니다.");
assert.equal(result.pagination.page, 1);
assert.equal(result.pagination.pageSize, 5);
assert.ok(result.pagination.totalCount >= 5);
assert.equal(result.pagination.hasNextPage, true);

const rawBySourceId = new Map(
  result.rawRecords.map((record) => [record.sourceId, record.rawPayload]),
);

for (const program of result.programs) {
  const raw = rawBySourceId.get(program.sourceId);
  assert.ok(raw, `raw payload가 있어야 합니다: ${program.sourceId}`);
  assert.equal(program.source, "kstartup");
  assert.equal(program.sourceId, String(raw.pbanc_sn).trim());
  assert.equal(program.title, String(raw.biz_pbanc_nm).trim());
  assert.equal(program.category, nullableString(raw.supt_biz_clsfc));
  assert.equal(program.description, htmlToPlainText(nullableString(raw.pbanc_ctnt)));
  assert.equal(
    program.target,
    htmlToPlainText(nullableString(raw.aply_trgt_ctnt)) ?? nullableString(raw.aply_trgt),
  );
  assert.equal(program.region, nullableString(raw.supt_regin));
  assert.equal(program.ministry, null, "공식 공고 응답에 소관부처 필드가 없습니다.");
  assert.equal(program.agency, nullableString(raw.pbanc_ntrp_nm));
  assert.equal(program.supportAmount, null);
  assert.equal(program.publishedDate, null, "공식 공고 응답에 등록일 필드가 없습니다.");
  assert.equal(program.sourceUpdatedDate, null, "공식 공고 응답에 수정일 필드가 없습니다.");
  assert.equal(program.originalText, nullableString(raw.pbanc_ctnt));
  assert.deepEqual(program.keywords, []);

  const expectedPeriod = parseKstartupApplicationPeriod(
    raw.pbanc_rcpt_bgng_dt,
    raw.pbanc_rcpt_end_dt,
  );
  assert.equal(program.startDate, expectedPeriod.startDate);
  assert.equal(program.endDate, expectedPeriod.endDate);
  assert.equal(program.rawApplicationPeriod, expectedPeriod.rawValue);
  assert.equal(program.isOngoing, expectedPeriod.isOngoing);

  const originalUrl = new URL(program.originalUrl);
  assert.equal(originalUrl.protocol, "https:");
  assert.equal(originalUrl.hostname, "www.k-startup.go.kr");
  assert.deepEqual(raw, rawBySourceId.get(program.sourceId));
}

console.log(
  JSON.stringify(
    {
      status: "passed",
      source: "kstartup",
      endpoint: "getAnnouncementInformation01",
      request: { page: 1, pageSize: 5 },
      pagination: result.pagination,
      validation: {
        actual_programs: result.programs.length,
        raw_payloads_preserved: result.rawRecords.length,
        item_issues: result.issues.length,
        published_date: "null (공식 응답에 필드 없음)",
        ministry: "null (공식 응답에 소관부처 필드 없음)",
      },
      programs: result.programs.map((program) => ({
        source_id: program.sourceId,
        title: program.title,
        category: program.category,
        agency: program.agency,
        target: program.target,
        region: program.region,
        start_date: program.startDate,
        end_date: program.endDate,
        original_url: program.originalUrl,
        application_url: program.applicationUrl,
      })),
    },
    null,
    2,
  ),
);

function nullableString(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).trim() || null;
}
