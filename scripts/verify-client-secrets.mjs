import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";

nextEnv.loadEnvConfig(process.cwd());

const values = [
  process.env.BIZINFO_API_KEY,
  process.env.KSTARTUP_API_KEY,
  process.env.SUPABASE_SECRET_KEY,
  process.env.SUPABASE_DATABASE_URL,
].filter((value) => value && value.length >= 8);
const files = [];
await walk(path.join(process.cwd(), ".next", "static"));

for (const file of files) {
  const contents = await readFile(file);
  if (values.some((value) => contents.includes(Buffer.from(value)))) {
    throw new Error(`클라이언트 bundle에서 서버 Secret이 감지되었습니다: ${file}`);
  }
}

console.log(JSON.stringify({ status: "passed", scanned_client_files: files.length }));

async function walk(directory) {
  if (!existsSync(directory)) return;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) await walk(target);
    else files.push(target);
  }
}
