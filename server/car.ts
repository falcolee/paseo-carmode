import { randomUUID } from "node:crypto";
import { speechTimeouts, type Drive, type AudioIssue, type SpeechTimeouts } from "../shared/contract.ts";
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

type SpeechResult = { speech?: string; audio?: string; issue?: AudioIssue };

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
  private readonly timeouts: SpeechTimeouts;
  private readonly pending = new Map<string, { work: Promise<SpeechResult>; expires?: ReturnType<typeof setTimeout> }>();

  constructor(selected: string, options: Omit<TalkOptions, "chosen">, speech?: Speech, timeouts?: SpeechTimeouts) {
    this.selected = selected;
    this.speech = speech;
    this.timeouts = timeouts ?? speechTimeouts.parse({});
    this.talk = new Talk({ ...options, chosen: () => this.stopped ? null : this.selected });
  }

  async stop() {
    this.stopped = true;
    for (const entry of this.pending.values()) clearTimeout(entry.expires);
    this.pending.clear();
    for (const request of this.requests) request.abort();
    await this.talk.drop(null);
    await this.talk.stop();
  }

  private async request<T>(run: (signal: AbortSignal) => Promise<T>, seconds: number) {
    const controller = new AbortController();
    this.requests.add(controller);
    const timeout = setTimeout(() => controller.abort(), seconds * 1000);
    try { return await run(controller.signal); }
    finally { clearTimeout(timeout); this.requests.delete(controller); }
  }

  // The host expires an RPC after 60 seconds. Keep the provider request alive across short polls.
  async speechResult(input: Extract<Drive, { action: "audio" | "recognize" | "poll" }>) {
    let ticket: string;
    if (input.action === "poll") ticket = input.ticket;
    else {
      if (this.pending.size >= 4) throw new Error("Too many speech requests.");
      ticket = randomUUID();
      const work = input.action === "audio" ? this.audio(input.call, input.part) : this.recognize(input.audio);
      const entry: { work: Promise<SpeechResult>; expires?: ReturnType<typeof setTimeout> } = { work };
      this.pending.set(ticket, entry);
      // A finished result is kept one minute for a poll that was already on its way.
      const done = () => {
        if (this.pending.get(ticket) !== entry) return;
        entry.expires = setTimeout(() => this.pending.delete(ticket), 60000);
        entry.expires.unref();
      };
      void work.then(done, done);
    }
    const entry = this.pending.get(ticket);
    if (!entry) throw new Error("Speech request expired.");
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([entry.work, new Promise<null>(resolve => {
        timer = setTimeout(() => resolve(null), 20000);
      })]);
      if (this.stopped) throw new Error("Car mode ended.");
      if (!result) return { ticket };
      this.retire(ticket, entry);
      return result;
    } catch (error) {
      this.retire(ticket, entry);
      throw error;
    } finally { clearTimeout(timer); }
  }

  private retire(ticket: string, entry: { expires?: ReturnType<typeof setTimeout> }) {
    clearTimeout(entry.expires);
    this.pending.delete(ticket);
  }

  async recognize(audio: string): Promise<SpeechResult> {
    const site = this.speech?.stt;
    if (!site || this.recognizing || this.stopped) throw new Error("Recognition unavailable.");
    this.recognizing = true;
    try {
      const text = await this.request(signal => transcribe(site, audio, signal), this.timeouts.recognition);
      if (this.stopped) throw new Error("Car mode ended.");
      return { speech: text };
    } catch (error) {
      if (!this.stopped && error instanceof Error && error.name === "AbortError") return { issue: "timeout" };
      throw new Error("Speech recognition failed.");
    }
    finally { this.recognizing = false; }
  }

  async audio(call: number, part: number) {
    const site = this.speech?.tts;
    const text = this.parts[part];
    if (!site || !text || call !== this.call || this.stopped) throw new Error("Audio unavailable.");
    const audio = await this.request(signal => synthesize(site, text, signal), this.timeouts.synthesis);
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
      }, voice, input.timeouts);
      await previous?.stop();
      return { ...idle, session: car.session, selected, stt: !!voice?.stt, language: voice?.language };
    }
    if (input.action === "stop") {
      if (this.current?.session === input.session) await this.stop();
      return idle;
    }
    if (this.current?.session !== input.session) throw new Error("Car mode ended.");
    if (input.action === "say" || input.action === "hear") return this.current.answer(input);
    return { ...idle, session: input.session, ...await this.current.speechResult(input) };
  }
}
