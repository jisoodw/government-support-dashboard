import { connection } from "next/server";
import { DashboardShell } from "@/components/dashboard-shell";
import { getDashboardData } from "@/lib/dashboard/get-dashboard-data";
import type { DashboardData } from "@/lib/dashboard/types";

export default async function Home() {
  await connection();

  let data: DashboardData | null = null;
  let loadError = false;

  try {
    data = await getDashboardData();
  } catch (error) {
    console.error("대시보드 데이터를 불러오지 못했습니다.", error);
    loadError = true;
  }

  return <DashboardShell data={data} loadError={loadError} />;
}
