import assert from "node:assert/strict";
import { requireServerEnv } from "./env.ts";
import { KstartupAdapter } from "../lib/sources/kstartup.ts";

const adapter = new KstartupAdapter({
  serviceKey: requireServerEnv("KSTARTUP_API_KEY"),
});
const result = await adapter.fetchPrograms({ page: 1, pageSize: 20 });

assert.equal(result.programs.length, 20, "실제 K-Startup 공고 20건이 필요합니다.");
assert.equal(result.rawRecords.length, 20);
assert.equal(result.issues.length, 0);
assert.equal(new Set(result.programs.map((program) => program.sourceId)).size, 20);
assert.equal(result.pagination.page, 1);
assert.equal(result.pagination.pageSize, 20);
assert.equal(result.pagination.hasNextPage, true);

console.log(
  JSON.stringify(
    {
      status: "passed",
      source: "kstartup",
      requested: 20,
      normalized: result.programs.length,
      raw_payloads: result.rawRecords.length,
      unique_source_ids: 20,
      item_issues: 0,
      pagination: result.pagination,
      database_writes: 0,
    },
    null,
    2,
  ),
);
