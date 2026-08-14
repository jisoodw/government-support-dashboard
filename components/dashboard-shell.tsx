"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Header } from "@/components/header";
import { Icon, type IconName } from "@/components/icons";
import { Sidebar } from "@/components/sidebar";
import type {
  DashboardData,
  DashboardSource,
  RecentProgram,
} from "@/lib/dashboard/types";

type DashboardShellProps = {
  data: DashboardData | null;
  loadError?: boolean;
};

const metricStyles: Array<{
  key:
    | "todayNewPrograms"
    | "todayClosingPrograms"
    | "closingWithin7DaysPrograms"
    | "aiAxPrograms"
    | "rndPrograms";
  label: string;
  icon: IconName;
  tone: string;
  note: string;
}> = [
  { key: "todayNewPrograms", label: "오늘 신규공고", icon: "new", tone: "bg-blue-50 text-blue-600", note: "원본 등록일 기준" },
  { key: "todayClosingPrograms", label: "오늘 마감", icon: "calendar", tone: "bg-rose-50 text-rose-600", note: "서울 날짜 기준" },
  { key: "closingWithin7DaysPrograms", label: "7일 내 마감", icon: "deadline", tone: "bg-amber-50 text-amber-600", note: "오늘 제외 · 종료 공고 제외" },
  { key: "aiAxPrograms", label: "AI · AX", icon: "sparkles", tone: "bg-violet-50 text-violet-600", note: "실제 공고 필드 기준" },
  { key: "rndPrograms", label: "R&D", icon: "programs", tone: "bg-cyan-50 text-cyan-600", note: "실제 공고 필드 기준" },
];

const categories = ["AX", "AI", "R&D", "바우처", "수출", "창업", "판로", "고용", "시설", "정책자금"];

export function DashboardShell({ data, loadError = false }: DashboardShellProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<SyncResponse | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const router = useRouter();
  const hasConnectedData = Boolean(data?.sources.some((source) => source.connected));

  useEffect(() => {
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  async function updateData() {
    setSyncing(true);
    setSyncError(null);
    setSyncResult(null);
    try {
      const response = await fetch("/api/sync", { method: "POST" });
      const payload = await response.json() as SyncResponse & { error?: string };
      if (!response.ok) throw new Error(payload.error ?? "업데이트에 실패했습니다.");
      setSyncResult(payload);
      router.refresh();
    } catch (error) {
      setSyncError(error instanceof Error ? error.message : "업데이트에 실패했습니다.");
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#f4f7f6]">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[268px] lg:block">
        <Sidebar />
      </aside>

      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button
            type="button"
            aria-label="메뉴 닫기"
            onClick={() => setMenuOpen(false)}
            className="absolute inset-0 bg-[#081b16]/50 backdrop-blur-sm"
          />
          <aside className="relative h-full w-[min(84vw,320px)] shadow-2xl">
            <Sidebar onNavigate={() => setMenuOpen(false)} />
            <button
              type="button"
              aria-label="메뉴 닫기"
              onClick={() => setMenuOpen(false)}
              className="absolute right-4 top-5 grid size-10 place-items-center rounded-xl bg-white/7 text-white/60 transition hover:bg-white/10 hover:text-white"
            >
              <Icon name="close" className="size-5" />
            </button>
          </aside>
        </div>
      )}

      <div className="lg:pl-[268px]">
        <Header onOpenMenu={() => setMenuOpen(true)} hasConnectedData={hasConnectedData} />

        <main className="mx-auto w-full max-w-[1600px] px-4 py-7 sm:px-6 lg:px-8 lg:py-9">
          <section className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div>
              <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-[#73867f]">
                <Icon name="calendar" className="size-4" />
                {data?.asOfDateLabel ?? "Asia/Seoul 기준"}
              </p>
              <h1 className="text-2xl font-extrabold tracking-[-0.045em] text-[#142c25] sm:text-[30px]">정부지원사업 대시보드</h1>
              <p className="mt-2 text-sm leading-6 text-[#72837d]">기업에 맞는 지원사업을 한곳에서 빠르게 확인하세요.</p>
            </div>
            <button
              type="button"
              disabled={syncing}
              onClick={updateData}
              className="inline-flex h-11 items-center justify-center gap-2 self-start rounded-xl bg-[#176b55] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#0d5543] disabled:cursor-wait disabled:opacity-60 md:self-auto"
            >
              <Icon name="refresh" className={`size-[17px] ${syncing ? "animate-spin" : ""}`} />
              {syncing ? "업데이트 중" : "데이터 업데이트"}
            </button>
          </section>

          {(syncResult || syncError) && (
            <section className={`mb-6 rounded-2xl border p-4 text-sm ${syncError ? "border-rose-200 bg-rose-50 text-rose-700" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
              {syncError ? syncError : (
                <div className="flex flex-wrap gap-x-8 gap-y-2">
                  <SyncResultLine name="기업마당" result={syncResult!.bizinfo} />
                  <SyncResultLine name="K-Startup" result={syncResult!.kstartup} />
                </div>
              )}
            </section>
          )}

          <section aria-label="사업 현황" className="grid gap-4 xl:grid-cols-[1.35fr_2fr]">
            <div className="relative min-h-[204px] overflow-hidden rounded-[22px] bg-[#155c4a] p-6 text-white shadow-[0_18px_50px_rgba(17,88,70,0.16)] sm:p-7">
              <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full border-[48px] border-white/[0.035]" />
              <div className="pointer-events-none absolute -bottom-24 right-16 size-52 rounded-full bg-emerald-300/[0.05]" />
              <div className="relative flex h-full flex-col justify-between gap-8">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-emerald-100/75">전체 지원사업</p>
                    <div className="mt-3 flex items-end gap-2">
                      <span className="text-5xl font-extrabold tracking-[-0.06em]">
                        {data ? formatCount(data.metrics.totalPrograms) : "—"}
                      </span>
                      <span className="pb-1 text-sm font-semibold text-emerald-100/60">개</span>
                    </div>
                  </div>
                  <div className="grid size-11 place-items-center rounded-2xl border border-white/10 bg-white/8 text-emerald-200">
                    <Icon name="building" className="size-5" />
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-emerald-100/65">
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/8 px-2.5 py-1">
                    <span className={`size-1.5 rounded-full ${hasConnectedData ? "bg-emerald-300" : "bg-rose-300"}`} />
                    {hasConnectedData ? "Supabase 연결됨" : "데이터 조회 실패"}
                  </span>
                  <span>{hasConnectedData ? "기업마당 · K-Startup 실제 공고 기준" : "연결 상태를 확인해 주세요"}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {metricStyles.map((metric) => (
                <article key={metric.key} className="flex min-h-[150px] flex-col rounded-[20px] border border-[#e0e8e5] bg-white p-4 shadow-[0_8px_30px_rgba(19,51,42,0.04)] sm:min-h-[204px] sm:p-5">
                  <div className={`grid size-9 place-items-center rounded-xl ${metric.tone}`}>
                    <Icon name={metric.icon} className="size-[17px]" />
                  </div>
                  <div className="mt-auto pt-5">
                    <p className="text-xs font-semibold leading-5 text-[#657972]">{metric.label}</p>
                    <p className="mt-1 text-[28px] font-extrabold tracking-[-0.04em] text-[#17372e]">
                      {data ? formatCount(data.metrics[metric.key]) : "—"}
                    </p>
                    <p className="mt-1 text-[10px] font-medium text-[#a0ada8]">{metric.note}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="mt-6 rounded-[22px] border border-[#e0e8e5] bg-white p-5 shadow-[0_8px_30px_rgba(19,51,42,0.035)] sm:p-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-extrabold tracking-[-0.025em] text-[#17372e]">관심 분야로 빠르게 찾기</h2>
                <p className="mt-1 text-xs text-[#81918b]">카테고리를 선택하면 실제 DB 필터 결과로 이동합니다.</p>
              </div>
              <Link href="/programs" className="hidden items-center gap-1 text-xs font-bold text-[#176b55] sm:flex">
                전체 카테고리
                <Icon name="arrow" className="size-4" />
              </Link>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              {categories.map((category, index) => (
                <Link
                  key={category}
                  href={`/programs?category=${encodeURIComponent(category)}`}
                  className={`rounded-xl border px-4 py-2.5 text-xs font-bold ${
                    index < 3
                      ? "border-[#cce7dd] bg-[#eff9f5] text-[#347462]"
                      : "border-[#e2e9e6] bg-white text-[#7f8f89]"
                  }`}
                >
                  {category}
                </Link>
              ))}
            </div>
          </section>

          <section className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="overflow-hidden rounded-[22px] border border-[#e0e8e5] bg-white shadow-[0_8px_30px_rgba(19,51,42,0.035)]">
              <div className="flex items-center justify-between border-b border-[#e9efed] px-5 py-5 sm:px-6">
                <div>
                  <h2 className="text-base font-extrabold tracking-[-0.025em] text-[#17372e]">최근 지원사업</h2>
                  <p className="mt-1 text-xs text-[#87958f]">신청 가능 공고 · 등록일, 접수 시작일 순</p>
                </div>
                <span className="rounded-full bg-[#f2f6f4] px-3 py-1.5 text-[10px] font-bold text-[#61746d]">
                  {data ? `${data.recentPrograms.length}건` : "—"}
                </span>
              </div>

              {loadError ? (
                <DashboardMessage
                  title="지원사업 데이터를 불러오지 못했습니다"
                  description="Supabase 연결을 확인한 뒤 페이지를 새로고침해 주세요."
                  tone="error"
                />
              ) : data?.recentPrograms.length ? (
                <div className="divide-y divide-[#e9efed]">
                  {data.recentPrograms.map((program) => (
                    <ProgramCard key={program.id} program={program} />
                  ))}
                </div>
              ) : (
                <DashboardMessage
                  title="표시할 지원사업이 없습니다"
                  description="Supabase에 공고가 저장되면 이 영역에 최신순으로 표시됩니다."
                  tone="empty"
                />
              )}
            </div>

            <aside className="rounded-[22px] border border-[#e0e8e5] bg-white p-5 shadow-[0_8px_30px_rgba(19,51,42,0.035)] sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-extrabold tracking-[-0.025em] text-[#17372e]">데이터 소스</h2>
                  <p className="mt-1 text-xs text-[#87958f]">실제 수집 서비스 연결 상태</p>
                </div>
                <Icon name="database" className="size-5 text-[#97a59f]" />
              </div>

              <div className="mt-5 space-y-3">
                {data?.sources.map((source) => (
                  <SourceStatus key={source.code} source={source} />
                ))}
                {!data && (
                  <p className="rounded-2xl bg-rose-50 p-4 text-xs font-semibold text-rose-700">
                    소스 상태를 조회하지 못했습니다.
                  </p>
                )}
              </div>

              {data?.sources.length ? (
                <div className="mt-5 space-y-2">
                  {data.sources.map((source) => (
                    <div key={source.code} className="rounded-2xl border border-[#d7e2de] bg-[#f8faf9] p-4">
                      <p className="text-[11px] font-bold text-[#536b62]">{source.name} 동기화</p>
                      <dl className="mt-3 space-y-2 text-[11px]">
                        <DataPair label="저장 공고" value={`${formatCount(source.programCount)}건`} />
                        <DataPair label="마지막 상태" value={source.lastSyncStatusLabel} />
                        <DataPair label="마지막 동기화" value={source.lastSyncLabel ?? "기록 없음"} />
                      </dl>
                    </div>
                  ))}
                </div>
              ) : null}

            </aside>
          </section>
        </main>
      </div>
    </div>
  );
}

function ProgramCard({ program }: { program: RecentProgram }) {
  const deadlineTone = {
    open: "bg-emerald-50 text-emerald-700",
    urgent: "bg-rose-50 text-rose-700",
    closed: "bg-[#f1f4f3] text-[#7e8b87]",
    neutral: "bg-amber-50 text-amber-700",
  }[program.deadlineTone];
  const sourceBadge =
    program.source === "kstartup"
      ? "bg-orange-50 text-orange-700"
      : "bg-blue-50 text-blue-700";

  return (
    <article className="px-5 py-5 transition-colors hover:bg-[#fbfcfc] sm:px-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-lg px-2 py-1 text-[10px] font-extrabold ${sourceBadge}`}>
              {program.sourceName}
            </span>
            {program.category && (
              <span className="rounded-lg bg-[#eff7f4] px-2 py-1 text-[10px] font-bold text-[#477467]">
                {program.category}
              </span>
            )}
            {program.publishedDate && (
              <span className="text-[10px] font-medium text-[#96a39e]">
                등록 {program.publishedDate.replaceAll("-", ".")}
              </span>
            )}
          </div>
          <h3 className="mt-2.5 text-[15px] font-extrabold leading-6 tracking-[-0.025em] text-[#1c3a31] sm:text-base">
            {program.title}
          </h3>
        </div>
        <span className={`shrink-0 self-start rounded-xl px-3 py-2 text-xs font-extrabold ${deadlineTone}`}>
          {program.deadlineLabel}
        </span>
      </div>

      <dl className="mt-4 grid gap-x-6 gap-y-2 rounded-2xl bg-[#f7f9f8] p-4 text-xs sm:grid-cols-2">
        {program.ministry && <DataPair label="소관부처" value={program.ministry} />}
        {program.agency && <DataPair label="기관" value={program.agency} />}
        {program.region && <DataPair label="지원지역" value={program.region} />}
        <DataPair label="지원대상" value={program.target ?? "정보 없음"} />
        <DataPair label="신청기간" value={program.applicationPeriod ?? "정보 없음"} />
      </dl>

      <div className="mt-4 flex justify-end">
        <a
          href={program.originalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#176b55] transition hover:text-[#0d493a]"
        >
          원문보기
          <Icon name="arrow" className="size-3.5" />
        </a>
      </div>
    </article>
  );
}

function SourceStatus({ source }: { source: DashboardSource }) {
  const accent = source.code === "bizinfo" ? "bg-[#2c75d5]" : "bg-[#ef6b4c]";
  const connected = source.connected;

  return (
    <div className="rounded-2xl border border-[#e5ece9] p-3.5">
      <div className="flex items-center gap-3">
        <span className={`size-2.5 shrink-0 rounded-full ${accent}`} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-extrabold text-[#2b493f]">{source.name}</p>
          <p className="mt-0.5 truncate text-[10px] text-[#95a19d]">{source.owner}</p>
        </div>
        <span className={`rounded-lg px-2 py-1 text-[9px] font-bold ${connected ? "bg-emerald-50 text-emerald-700" : "bg-[#f2f5f4] text-[#93a09b]"}`}>
          {connected ? "연결됨" : "연결 전"}
        </span>
      </div>
      <p className="mt-2 pl-5 text-[10px] font-semibold text-[#7b8c86]">
        저장 공고 {formatCount(source.programCount)}건
      </p>
    </div>
  );
}

function DashboardMessage({
  title,
  description,
  tone,
}: {
  title: string;
  description: string;
  tone: "error" | "empty";
}) {
  return (
    <div className="grid min-h-[342px] place-items-center px-6 py-12 text-center">
      <div className="max-w-sm">
        <div className={`mx-auto grid size-[76px] place-items-center rounded-[24px] ${tone === "error" ? "bg-rose-50 text-rose-600" : "bg-[#edf7f3] text-[#3b8b72]"}`}>
          <Icon name="database" className="size-8" />
        </div>
        <h3 className="mt-5 text-base font-extrabold tracking-[-0.02em] text-[#244038]">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-[#7b8c86]">{description}</p>
      </div>
    </div>
  );
}

function DataPair({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      <dt className="shrink-0 font-semibold text-[#899891]">{label}</dt>
      <dd className="min-w-0 break-words font-bold leading-5 text-[#40584f]">{value}</dd>
    </div>
  );
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("ko-KR").format(value);
}

type SyncCounts = {
  inserted_count: number;
  updated_count: number;
  unchanged_count: number;
  failed_count: number;
  finished_at: string;
};

type SyncResponse = { bizinfo: SyncCounts; kstartup: SyncCounts };

function SyncResultLine({ name, result }: { name: string; result: SyncCounts }) {
  return <p><strong>{name}</strong> · 신규 {result.inserted_count} / 수정 {result.updated_count} / 변경없음 {result.unchanged_count} / 실패 {result.failed_count}</p>;
}
