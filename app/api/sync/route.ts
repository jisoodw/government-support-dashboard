import { NextResponse } from "next/server";
import { runMvpIncrementalSync } from "@/lib/sync/incremental-sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let running = false;

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "허용되지 않은 요청입니다." }, { status: 403 });
  }
  if (running) {
    return NextResponse.json({ error: "이미 데이터 업데이트가 진행 중입니다." }, { status: 409 });
  }

  running = true;
  try {
    const result = await runMvpIncrementalSync();
    return NextResponse.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("증분 동기화 실패", error);
    return NextResponse.json(
      { error: "데이터 업데이트에 실패했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  } finally {
    running = false;
  }
}

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (fetchSite && fetchSite !== "same-origin") return false;
  if (!origin || !host) return process.env.NODE_ENV !== "production";
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
