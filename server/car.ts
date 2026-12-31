import { randomUUID } from "node:crypto";
import type { Drive } from "../shared/contract.ts";
import { Talk, type TalkOptions } from "./talk.ts";
import { synthesize, transcribe, type Speech } from "./speech.ts";

// Keep each MP3 under the response budget. Prefer a sentence boundary, then a word.
function speechParts(text: string) {
  const parts: string[] = [];
  for (let offset = 0; offset < text.length;) {
    const window = text.slice(offset, offset + 220).replace(/[\uD800-\uDBFF]$/, "");
    let length = window.length || 1;
    if (offset + length < text.length) {
      const end = Math.max(...["。", "！", "？", ". ", "! ", "? "].map(mark => window.lastIndexOf(mark)));
      const space = window.lastIndexOf(" ");
      if (end > 0) length = end + 1;
      else if (space > 0) length = space + 1;
    }
    parts.push(text.slice(offset, offset + length));
    offset += length;
  }
  return parts;
}

export class Car {
  readonly selected: string;
  readonly session = randomUUID();
  readonly talk: Talk;
  private call = 0;
  private parts: string[] = [];
  private busy = false;
  private waiting = false;
  private stopped = false;
  private readonly speech?: Speech;
  private readonly requests = new Set<AbortController>();
  private recognizing = false;

  constructor(selected: string, options: Omit<TalkOptions, "chosen">, speech?: Speech) {
    this.selected = selected;
    this.speech = speech;
    this.talk = new Talk({ ...options, chosen: () => this.stopped ? null : this.selected });
  }

  async stop() {
    this.stopped = true;
    for (const request of this.requests) request.abort();
    await this.talk.drop(null);
    await this.talk.stop();
  }

  private async request<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs = 15000) {
    const controller = new AbortController();
    this.requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try { return await run(controller.signal); }
    finally { clearTimeout(timeout); this.requests.delete(controller); }
  }

  async recognize(audio: string) {
    const site = this.speech?.stt;
    if (!site || this.recognizing || this.stopped) throw new Error("Recognition unavailable.");
    this.recognizing = true;
    try {
      const text = await this.request(signal => transcribe(site, audio, signal), 110000);
      if (this.stopped) throw new Error("Car mode ended.");
      return text;
    } catch { throw new Error("Speech recognition failed."); }
    finally { this.recognizing = false; }
  }

  async audio(call: number, part: number) {
    const site = this.speech?.tts;
    const text = this.parts[part];
    if (!site || !text || call !== this.call || this.stopped) throw new Error("Audio unavailable.");
    const audio = await this.request(signal => synthesize(site, text, signal), 45000);
    if (this.stopped || call !== this.call) throw new Error("Reply changed.");
    return audio;
  }

  async answer(input: Extract<Drive, { action: "say" | "hear" }>) {
    if (this.busy || this.waiting !== (input.action === "hear")) throw new Error("Car mode is out of sync.");
    this.busy = true;
    try {
      // The next request confirms the client received the previous reply.
      if (this.call) this.talk.sent(this.call, true);
      this.parts = [];
      const call = ++this.call;
      const reply = input.action === "say"
        ? await this.talk.tell(this.session, "car mode", input.words, call)
        : await this.talk.hear(this.session, call);
      if (this.stopped) throw new Error("Car mode ended.");
      this.waiting = reply.status === "waiting";
      const speech = this.waiting ? "" : reply.status === "permission" ? "Paseo needs a decision. Review it in Paseo when parked."
        : reply.error ? reply.text.split(" Tell the person")[0] : reply.text;
      if (this.speech?.tts && speech) this.parts = speechParts(speech);
      const sound = this.parts.length && !input.deferAudio ? await this.audio(call, 0) : {};
      if (this.stopped) throw new Error("Car mode ended.");
      return { session: this.session, speech, ...sound, call, parts: this.parts.length, waiting: this.waiting, accepted: input.action === "say" && !reply.error };
    } finally {
      this.busy = false;
    }
  }
}

type CarOptions = Pick<TalkOptions, "chats" | "holdMs" | "counts" | "onCounts"> & {
  speech?: () => Promise<Speech>;
  selected?: () => string | null;
};

export class CarSessions {
  current?: Car;
  private generation = 0;

  forAgent(agent: string) {
    return this.current?.selected === agent ? this.current.talk : undefined;
  }

  async stop() {
    this.generation++;
    const car = this.current;
    this.current = undefined;
    await car?.stop();
  }

  async drive(input: Drive, options: CarOptions) {
    const idle = { session: "", speech: "", waiting: false };
    if (input.action === "start") {
      const selected = input.agentId ?? options.selected?.();
      if (!selected) throw new Error("Choose a chat first.");
      const generation = ++this.generation;
      const chat = await options.chats.get(selected);
      if (!chat || chat.archived) throw new Error("This chat is unavailable.");
      const voice = await options.speech?.();
      if (generation !== this.generation) throw new Error("Car mode ended.");
      const previous = this.current;
      const car = this.current = new Car(selected, {
        file: null, chats: options.chats, holdMs: options.holdMs ?? 4000,
        counts: options.counts, onCounts: options.onCounts,
      }, voice);
      await previous?.stop();
      return { ...idle, session: car.session, selected, stt: !!voice?.stt, language: voice?.language };
    }
    if (input.action === "stop") {
      if (this.current?.session === input.session) await this.stop();
      return idle;
    }
    if (this.current?.session !== input.session) throw new Error("Car mode ended.");
    if (input.action === "audio") return { ...idle, session: input.session, ...await this.current.audio(input.call, input.part) };
    if (input.action === "recognize") return { ...idle, session: input.session, speech: await this.current.recognize(input.audio) };
    return this.current.answer(input);
  }
}
