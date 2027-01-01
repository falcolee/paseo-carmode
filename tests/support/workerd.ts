import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { arch, platform, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MAIN, relayModules } from "../../scripts/relay-modules.mjs";
import { until } from "./until.ts";

/** Cloudflare's own engine on this computer, with the relay's real files. It reaches nothing outside. */
const require = createRequire(import.meta.url);
const windows = platform() === "win32";
const workerdPackage = `@cloudflare/workerd-${windows ? "windows" : platform()}-${arch() === "x64" ? "64" : arch()}`;
const BINARY = (() => {
  try {
    const manifest = createRequire(require.resolve("workerd")).resolve(`${workerdPackage}/package.json`);
    return join(dirname(manifest), "bin", windows ? "workerd.exe" : "workerd");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "MODULE_NOT_FOUND") throw error;
    return null;
  }
})();
const text = (s: string) => JSON.stringify(s);

/** Why this computer can't run the relay's engine, or null when it can: it needs a newer macOS than it may find. */
export const workerdProblem: string | null = (() => {
  if (!BINARY || !existsSync(BINARY)) return "workerd isn't installed for this platform";
  const run = spawnSync(BINARY, ["--version"], { encoding: "utf8" }), said = `${run.stderr ?? ""}${run.stdout ?? ""}`, older = /built for macOS ([\d.]+) which is newer than running OS/.exec(said);
  if (run.status === 0) return null;
  return older ? `workerd needs macOS ${older[1]} or newer` : said.trim().split("\n")[0] || `workerd exited with ${run.status}`;
})();

async function freePort() { const s = createServer(); await new Promise<void>(r => s.listen(0, "127.0.0.1", r)); const { port } = s.address() as AddressInfo; await new Promise(r => s.close(r)); return port; }

export async function workerd(o: { env: Record<string, string>; /** The files as they were uploaded. */ modules?: { name: string; text: string }[]; /** Around the relay's object: a clock that runs ahead. */ entry?: string }) {
  if (!BINARY || !existsSync(BINARY)) throw new Error("workerd isn't installed for this platform");
  const folder = await mkdtemp(join(tmpdir(), "voice-workerd-")), port = await freePort(), output: string[] = [];
  const entry = o.entry ? [{ name: "test-entry.js", text: o.entry }] : [];
  await mkdir(join(folder, "data"));
  const write = async (modules: { name: string; text: string }[], env: Record<string, string>) => {
  for (const m of [...entry, ...modules]) { await mkdir(dirname(join(folder, m.name)), { recursive: true }); await writeFile(join(folder, m.name), m.text); }
  const list = (o.entry ? [...entry, ...modules] : [modules.find(m => m.name === MAIN)!, ...modules.filter(m => m.name !== MAIN)]).map(m => `(name = ${text(m.name)}, esModule = embed ${text(m.name)})`).join(", ");
  await writeFile(join(folder, "config.capnp"), `using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (
  services = [
    (name = "main", worker = (
      modules = [${list}],
      compatibilityDate = "2026-12-01",
      bindings = [(name = "RELAY", durableObjectNamespace = "RelayObject"), ${Object.entries(env).map(([k, v]) => `(name = ${text(k)}, text = ${text(v)})`).join(", ")}],
      durableObjectNamespaces = [(className = "RelayObject", uniqueKey = "relay", enableSql = true)],
      durableObjectStorage = (localDisk = "data"), globalOutbound = "internet")),
    (name = "internet", external = (address = "127.0.0.1:9", http = ())),
    (name = "data", disk = (path = ${text(join(folder, "data"))}, writable = true)),
  ],
  sockets = [(name = "http", address = "127.0.0.1:${port}", http = (), service = "main")]
);
`);
  };
  await write([...o.modules ?? await relayModules()] as { name: string; text: string }[], o.env);
  let child: ChildProcess | null = null;
  const w = {
    port, folder, output,
    async start() {
      child = spawn(BINARY, ["serve", "config.capnp"], { cwd: folder, stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH } });
      for (const s of [child.stdout!, child.stderr!]) s.on("data", d => output.push(String(d)));
      await until("it answers", () => { if (!child || child.exitCode !== null || child.signalCode !== null) throw new Error(`workerd ended: ${output.join("").slice(0, 2_000)}`); return fetch(`http://127.0.0.1:${port}/`).then(r => r.status === 404, () => false); });
    },
    async kill() { const c = child; child = null; if (!c || c.exitCode !== null) return; const gone = new Promise(r => c.once("exit", r)); c.kill("SIGKILL"); await gone; },
    /** Another version in its place: what it keeps stays, every connection closes. */
    async replace(modules: { name: string; text: string }[], env: Record<string, string>) { await w.kill(); await write(modules, env); await w.start(); },
    async end() { await w.kill(); await rm(folder, { recursive: true, force: true }); },
  };
  await w.start();
  return w;
}
