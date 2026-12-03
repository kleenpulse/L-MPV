/*
 * Puts the pinned native binaries into src-tauri/binaries/.
 *
 *   bun scripts/fetch-binaries.ts                 fetch what is missing
 *   bun scripts/fetch-binaries.ts --from <dir>    take matching files from a folder first
 *   bun scripts/fetch-binaries.ts --check         verify only, download nothing
 *   bun scripts/fetch-binaries.ts --print <file>  list size and sha256 of an archive's files
 *
 * A file is accepted only when its size and sha256 equal the pin in
 * scripts/binary-pins.ts, wherever it came from.
 */

import { copyFile, mkdir, mkdtemp, rename, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { BINARY_PINS, type PinnedBinary } from "./binary-pins";

const ROOT = resolve(dirname(Bun.fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "src-tauri", "binaries");
const CACHE_DIR = join(ROOT, ".binaries-cache");

/** bsdtar reads both .7z and .zip. Windows ships it; GNU tar on PATH does not read .7z. */
function tarPath(): string {
  const windowsTar = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe");
  return existsSync(windowsTar) ? windowsTar : "tar";
}

async function sha256Of(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

async function sizeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).size;
  } catch {
    return null;
  }
}

async function matches(path: string, pin: { size: number; sha256: string }): Promise<boolean> {
  if ((await sizeOf(path)) !== pin.size) return false;
  return (await sha256Of(path)) === pin.sha256;
}

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

async function download(pin: PinnedBinary, to: string): Promise<void> {
  const part = `${to}.part`;
  console.log(`  downloading ${megabytes(pin.archive.size)} from ${new URL(pin.archive.url).host}`);
  const response = await fetch(pin.archive.url, { redirect: "follow" });
  if (!response.ok || !response.body) throw new Error(`${pin.archive.url} answered ${response.status}`);

  const writer = Bun.file(part).writer();
  let received = 0;
  for await (const chunk of response.body) {
    received += chunk.byteLength;
    if (received > pin.archive.size) {
      await writer.end();
      await rm(part, { force: true });
      throw new Error(`${pin.as}: the download is larger than the pinned ${pin.archive.size} bytes`);
    }
    writer.write(chunk);
  }
  await writer.end();

  if (!(await matches(part, pin.archive))) {
    await rm(part, { force: true });
    throw new Error(`${pin.as}: the downloaded archive does not match its pin`);
  }
  await rename(part, to);
}

async function extract(archive: string, member: string, into: string): Promise<string> {
  const run = Bun.spawn([tarPath(), "-xf", archive, "-C", into, member], { stdout: "ignore", stderr: "pipe" });
  const [code, errors] = await Promise.all([run.exited, new Response(run.stderr).text()]);
  if (code !== 0) throw new Error(`could not extract ${member} from ${basename(archive)}: ${errors.trim()}`);
  return join(into, ...member.split("/"));
}

async function place(pin: PinnedBinary, fromDirs: string[]): Promise<string> {
  const target = join(OUT_DIR, pin.as);
  if (await matches(target, pin.file)) return "already in place";

  for (const dir of fromDirs) {
    const candidate = join(dir, pin.as);
    if (await matches(candidate, pin.file)) {
      await copyFile(candidate, target);
      return `copied from ${dir}`;
    }
  }

  const archive = join(CACHE_DIR, basename(new URL(pin.archive.url).pathname));
  if (!(await matches(archive, pin.archive))) await download(pin, archive);

  const scratch = await mkdtemp(join(CACHE_DIR, "extract-"));
  try {
    const extracted = await extract(archive, pin.file.path, scratch);
    if (!(await matches(extracted, pin.file))) throw new Error(`${pin.as}: the extracted file does not match its pin`);
    await copyFile(extracted, target);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
  return "fetched";
}

async function check(): Promise<boolean> {
  let ok = true;
  for (const pin of BINARY_PINS) {
    const good = await matches(join(OUT_DIR, pin.as), pin.file);
    console.log(`${good ? "ok      " : "MISMATCH"}  ${pin.as}`);
    ok &&= good;
  }
  if (!ok) console.error("\nRun `bun scripts/fetch-binaries.ts` to fetch the pinned files.");
  return ok;
}

async function print(archive: string): Promise<void> {
  console.log(`archive  size ${await sizeOf(archive)}  sha256 ${await sha256Of(archive)}`);
  await mkdir(CACHE_DIR, { recursive: true });
  const scratch = await mkdtemp(join(CACHE_DIR, "print-"));
  try {
    const run = Bun.spawn([tarPath(), "-xf", archive, "-C", scratch], { stdout: "ignore", stderr: "inherit" });
    if ((await run.exited) !== 0) throw new Error(`could not extract ${archive}`);
    const files = [...new Bun.Glob("**/*.{dll,exe}").scanSync({ cwd: scratch })].sort();
    for (const file of files) {
      const path = join(scratch, file);
      console.log(`${file.replaceAll("\\", "/")}  size ${await sizeOf(path)}  sha256 ${await sha256Of(path)}`);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const fromDirs: string[] = [];
  let mode: "fetch" | "check" | "print" = "fetch";
  let printTarget = "";

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--check") mode = "check";
    else if (arg === "--from" && args[i + 1]) fromDirs.push(resolve(args[++i]));
    else if (arg === "--print" && args[i + 1]) {
      mode = "print";
      printTarget = resolve(args[++i]);
    } else throw new Error(`unknown argument: ${arg}`);
  }

  if (mode === "print") return print(printTarget);
  if (mode === "check") {
    if (!(await check())) process.exit(1);
    return;
  }

  await mkdir(OUT_DIR, { recursive: true });
  await mkdir(CACHE_DIR, { recursive: true });
  for (const pin of BINARY_PINS) {
    console.log(`${pin.as}  (${pin.what}, ${pin.licence})`);
    console.log(`  ${await place(pin, fromDirs)}`);
  }
}

await main();
