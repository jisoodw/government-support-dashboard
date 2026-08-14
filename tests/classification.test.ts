import assert from "node:assert/strict";
import test from "node:test";
import { classifyProgram } from "../lib/classification/rules.ts";

test("제목·공식 분류·개요·키워드에서 복수 카테고리를 분류한다", () => {
  assert.deepEqual(classifyProgram({
    title: "생성형 AI 기반 수출 바우처",
    category: "기술개발",
    description: "해외진출을 위한 연구개발 사업",
    keywords: ["사업화"],
  }), ["AI", "R&D", "바우처", "수출", "사업화"]);
});

test("일치 규칙이 없으면 기타로 분류한다", () => {
  assert.deepEqual(classifyProgram({
    title: "지역 기업 지원",
    category: null,
    description: null,
    keywords: [],
  }), ["기타"]);
});
