import assert from "node:assert/strict";
import nextEnv from "@next/env";
import {
  BizinfoAdapter,
  BizinfoAdapterError,
  htmlToPlainText,
  parseBizinfoApplicationPeriod,
} from "../lib/sources/bizinfo.ts";

const { loadEnvConfig } = nextEnv;
loadEnvConfig(process.cwd());

async function main() {
  const adapter = new BizinfoAdapter();
  const query = { page: 1, pageSize: 5 } as const;
  const payload = await adapter.fetch(query);
  let validated;
  try {
    validated = adapter.validate(payload);
  } catch (error) {
    if (
      error instanceof BizinfoAdapterError &&
      error.code === "RESPONSE_SCHEMA_CHANGED"
    ) {
      console.error(
        JSON.stringify({
          status: "schema_mismatch",
          message: error.message,
          responseShape: describeShape(payload),
        }),
      );
    }
    throw error;
  }

  // 이미 받은 동일 payload로 normalize를 검증해 실제 API를 중복 호출하지 않습니다.
  const collectedAt = new Date().toISOString();
  const programs = [];
  const rawRecords = [];
  const issues = [];
  for (let index = 0; index < validated.items.length; index += 1) {
    const item = validated.items[index];
    try {
      const program = adapter.normalize(item, collectedAt);
      programs.push(program);
      rawRecords.push({ sourceId: program.sourceId, rawPayload: item });
    } catch (error) {
      issues.push({ index, message: error instanceof Error ? error.message : "알 수 없는 오류" });
    }
  }
  const result = {
    programs,
    rawRecords,
    issues,
    pagination: {
      page: validated.page,
      pageSize: validated.pageSize,
      totalCount: validated.totalCount,
      hasNextPage: validated.page * validated.pageSize < validated.totalCount,
    },
  };

  if (result.programs.length < 5) {
    throw new Error(
      `실제 공고가 ${result.programs.length}건만 반환되어 최소 5건 검증 조건을 충족하지 못했습니다.`,
    );
  }

  // 원본 payload의 필드 존재 여부와 normalize된 값만 출력합니다. API Key와 전체 본문은 출력하지 않습니다.
  const verification = result.programs.map((program, index) => {
    const raw = result.rawRecords[index].rawPayload;
    const rawPeriod = stringOrNull(raw.reqstBeginEndDe);
    const parsedPeriod = parseBizinfoApplicationPeriod(rawPeriod);

    assert.equal(program.sourceId, stringOrNull(raw.pblancId));
    assert.equal(program.title, stringOrNull(raw.pblancNm));
    assert.equal(program.ministry, stringOrNull(raw.jrsdInsttNm));
    assert.equal(program.agency, stringOrNull(raw.excInsttNm));
    assert.equal(program.category, stringOrNull(raw.pldirSportRealmLclasCodeNm));
    assert.equal(program.target, stringOrNull(raw.trgetNm));
    assert.equal(program.description, htmlToPlainText(stringOrNull(raw.bsnsSumryCn)));
    assert.equal(program.originalText, stringOrNull(raw.bsnsSumryCn));
    assert.equal(program.originalUrl, stringOrNull(raw.pblancUrl));
    assert.equal(program.applicationUrl, stringOrNull(raw.rceptEngnHmpgUrl));
    assert.equal(program.rawApplicationPeriod, rawPeriod);
    assert.equal(program.startDate, parsedPeriod.startDate);
    assert.equal(program.endDate, parsedPeriod.endDate);
    assert.equal(program.isOngoing, parsedPeriod.isOngoing);
    assert.equal(program.publishedDate, officialDate(stringOrNull(raw.creatPnttm)));

    return {
      index,
      semanticMatch: true,
      sourceId: program.sourceId,
      title: program.title,
      ministry: program.ministry,
      agency: program.agency,
      category: program.category,
      target: program.target,
      descriptionNormalized: program.description !== null,
      applicationPeriod: {
        raw: program.rawApplicationPeriod,
        startDate: program.startDate,
        endDate: program.endDate,
        isOngoing: program.isOngoing,
      },
      publishedDate: program.publishedDate,
      keywords: program.keywords,
      originalUrl: program.originalUrl,
      rawFieldNames: Object.keys(raw).sort(),
    };
  });

  console.log(
    JSON.stringify(
      {
        status: "passed",
        source: adapter.source,
        verifiedCount: result.programs.length,
        issues: result.issues,
        pagination: result.pagination,
        verification,
      },
      null,
      2,
    ),
  );
}

function stringOrNull(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).trim() || null;
}

function officialDate(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})[-./]?(\d{2})[-./]?(\d{2})/u);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

function describeShape(value: unknown, depth = 0): unknown {
  if (depth > 4) return typeof value;
  if (Array.isArray(value)) {
    return { kind: "array", length: value.length, first: describeShape(value[0], depth + 1) };
  }
  if (typeof value !== "object" || value === null) return typeof value;
  return {
    kind: "object",
    keys: Object.keys(value as Record<string, unknown>).sort(),
    children: Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, child]) => typeof child === "object" && child !== null)
        .slice(0, 8)
        .map(([key, child]) => [key, describeShape(child, depth + 1)]),
    ),
  };
}

main().catch((error: unknown) => {
  if (error instanceof BizinfoAdapterError) {
    console.error(JSON.stringify({ status: "failed", code: error.code, message: error.message }));
    process.exitCode = 1;
    return;
  }
  throw error;
});
