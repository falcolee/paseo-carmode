import { File } from "node:buffer";
import { homedir } from "node:os";
import { join } from "node:path";
import { URL } from "node:url";
import { z } from "zod";
import type { AudioIssue } from "../shared/contract.ts";
import { readJson } from "./files-atomic.ts";

const endpoint = z.object({
  provider: z.literal("openai"), baseUrl: z.string().trim().min(1), apiKey: z.string().trim().optional(),
  model: z.string().trim().optional(), voice: z.string().trim().optional(), language: z.string().trim().optional(),
});
type Endpoint = z.infer<typeof endpoint>;
type Feature = { enabled?: boolean; stt?: unknown; tts?: unknown };
type Config = { features?: { voiceMode?: Feature; dictation?: Feature } };

function target(value: unknown): Endpoint | undefined {
  const parsed = endpoint.safeParse(value);
  if (!parsed.success) return;
  const url = URL.parse(parsed.data.baseUrl);
  if (!url || url.username || url.password || url.search || url.hash) return;
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return;
  return { ...parsed.data, baseUrl: url.href.replace(/\/+$/, "") };
}

export async function speechSettings(home = process.env.PASEO_HOME ?? join(homedir(), ".paseo")) {
  const config = await readJson<Config>(join(home, "config.json")).catch(() => null);
  const voice = config?.features?.voiceMode, dictation = config?.features?.dictation;
  const stt = (voice?.enabled === true ? target(voice.stt) : undefined)
    ?? (dictation?.enabled === true ? target(dictation.stt) : undefined);
  const tts = voice?.enabled === true ? target(voice.tts) : undefined;
  const language = stt?.language && /^[a-z]{2,3}(-[a-z]{2})?$/i.test(stt.language) ? stt.language : "en-US";
  return { stt, tts, language };
}

export type Speech = Awaited<ReturnType<typeof speechSettings>>;

class SpeechFailure extends Error {
  readonly issue: AudioIssue;
  constructor(issue: AudioIssue) {
    super("Speech service unavailable.");
    this.issue = issue;
  }
}

async function post(site: Endpoint, path: string, body: string | FormData, signal: AbortSignal) {
  const headers: Record<string, string> = {};
  if (site.apiKey) headers.Authorization = "Bearer " + site.apiKey;
  if (typeof body === "string") headers["Content-Type"] = "application/json";
  const response = await fetch(site.baseUrl + "/audio/" + path, {
    method: "POST", redirect: "error", signal, headers, body,
  });
  if (!response.ok) {
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) throw new SpeechFailure("auth");
    if (response.status === 429) throw new SpeechFailure("busy");
    if (response.status === 408 || response.status === 504) throw new SpeechFailure("timeout");
    throw new SpeechFailure(response.status >= 500 ? "service" : "request");
  }
  return response;
}

export async function transcribe(site: Endpoint, audio: string, signal: AbortSignal) {
  const form = new FormData();
  form.append("file", new File([Buffer.from(audio, "base64")], "speech.wav", { type: "audio/wav" }));
  const model = site.model || "whisper-1";
  form.append("model", model);
  form.append("response_format", "json");
  if (site.language) form.append(model.startsWith("gpt-transcribe") ? "languages[]" : "language", site.language.split("-")[0]);
  const response = await post(site, "transcriptions", form, signal);
  const result = await response.json() as { text?: unknown };
  if (typeof result.text !== "string" || result.text.length > 2100) throw new Error("Invalid transcription.");
  return result.text.trim();
}

export async function synthesize(site: Endpoint, input: string, signal: AbortSignal): Promise<{ audio?: string; issue?: AudioIssue }> {
  try {
    const audio = await mp3(site, input, signal);
    return audio ? { audio } : { issue: "invalid" };
  } catch (error) {
    if (signal.aborted) return { issue: "timeout" };
    return { issue: error instanceof SpeechFailure ? error.issue : "network" };
  }
}

async function mp3(site: Endpoint, input: string, signal: AbortSignal) {
  const body = JSON.stringify({ input, model: site.model || "tts-1", voice: site.voice || "alloy", response_format: "mp3" });
  const response = await post(site, "speech", body, signal);
  if (!response.body || !/^(audio\/|application\/octet-stream)/i.test(response.headers.get("content-type") ?? "")) return;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 1_000_000) return;
    chunks.push(chunk);
  }
  if (size) return Buffer.concat(chunks).toString("base64");
}
