import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { drive } from "../client/drive.ts";
import { speechSettings } from "../server/speech.ts";
import { BLOCK, RATE, segment } from "../client/microphone.ts";
import { Service } from "../server/service.ts";
import { CarSessions } from "../server/car.ts";
import { recordingSeconds, speechTimeouts } from "../shared/contract.ts";
import { randomUUID } from "node:crypto";
import { fakeChats } from "./support/chat.ts";
import { fakeFacts } from "./support/facts.ts";

test("the composer starts in the open chat without changing the saved chat", async t => {
  const directory = await mkdtemp(join(tmpdir(), "voice-car-"));
  const { chats, x } = fakeChats(["assistant", "other", "old"]);
  const service = new Service({ directory, version: "test", chats, ...fakeFacts(), holdMs: 5 });
  t.after(async () => { await service.stop(); await rm(directory, { recursive: true }); });
  const start = (agentId: string) => service.drive({ action: "start", agentId });
  x.info.get("old")!.archived = true;
  await assert.rejects(start("missing"));
  await assert.rejects(start("old"));
  const first = await start("assistant");
  assert.equal((await service.view()).chat, null);
  const { session } = await start("other");
  await assert.rejects(service.drive({ action: "say", session: first.session, words: "Late" }));
  await service.drive({ action: "stop", session: first.session });
  assert.equal((await service.drive({ action: "say", session, words: "Progress" })).accepted, true);
  assert.deepEqual(x.sent.map(m => m.chat), ["other"]);
  const turn = x.begin("other", [x.sent[0].id]);
  await service.turnEnded("other", x.end("other", turn, "Done."), "completed");
  assert.match((await service.drive({ action: "hear", session })).speech, /^Done/);
  assert.equal((await service.view()).chat, null);
});

test("car mode follows the selected chat, tracks the reply and expires on a chat change", async t => {
  const directory = await mkdtemp(join(tmpdir(), "voice-car-"));
  const { chats, x } = fakeChats(["assistant", "other"]);
  const service = new Service({ directory, version: "test", chats, ...fakeFacts(), holdMs: 5 });
  t.after(async () => { await service.stop(); await rm(directory, { recursive: true }); });
  await assert.rejects(service.drive({ action: "start" }));
  await service.act({ do: "chat", id: "assistant" });
  const { session } = await service.drive({ action: "start" });
  const say = (words: string) => service.drive({ action: "say", session, words });
  assert.equal((await say("Any news")).waiting, true);
  assert.deepEqual(x.words(), ["Any news"]);
  assert.match(x.sent[0].text, /never a permission/);
  const turn = x.begin("assistant", [x.sent[0].id]);
  await service.turnEnded("assistant", x.end("assistant", turn, "Ready. ```private code```"), "completed");
  const reply = await service.drive({ action: "hear", session });
  assert.match(reply.speech, /^Ready\./);
  assert.doesNotMatch(reply.speech, /private|Tell the person/);
  await service.act({ do: "counts", on: true });
  await say("Continue");
  const message = { agent: "assistant", message: x.sent[1].id, text: x.sent[1].text };
  const result = await service.vouches(message);
  assert.equal(result.counts && result.heard?.answers[0].turn, turn.id);
  await service.act({ do: "chat", id: "other" });
  assert.equal((await service.vouches(message)).counts, false);
  await assert.rejects(say("Try again"));
  assert.equal(x.sent.length, 2);
});

test("Paseo configuration supplies recognition and synthesis without sending credentials to the page", async t => {
  const directory = await mkdtemp(join(tmpdir(), "voice-audio-"));
  const { chats, x } = fakeChats();
  const service = new Service({ directory, version: "test", chats, ...fakeFacts(), holdMs: 5, speech: () => speechSettings(directory) });
  t.after(async () => { await service.stop(); await rm(directory, { recursive: true }); });
  const site = { provider: "openai", baseUrl: "https://speech.example/v1/", apiKey: "server-secret" };
  const voiceMode = { enabled: true, stt: { ...site, language: "zh" }, tts: { ...site, voice: "sample" } };
  const config = join(directory, "config.json");
  await writeFile(config, JSON.stringify({ features: { voiceMode } }));
  const page = await service.act({ do: "chat", id: "assistant" });
  assert.deepEqual(page.speech, { language: "zh", tts: true, stt: true });
  const start = await service.drive({ action: "start" });
  assert.doesNotMatch(JSON.stringify([start, page]), /server-secret|speech.example/);
  const { session } = start;
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, ...options });
    if (url.endsWith("transcriptions")) return Response.json({ text: "你好助手，查询进度。" });
    return new Response("mp3", { headers: { "Content-Type": "audio/mpeg" } });
  });
  let audio;
  const process = segment(data => { audio = data; }, false, 60);
  const silence = new Float32Array(1024);
  for (let i = 0; i < 20; i++) process(silence);
  assert.equal(audio, undefined);
  for (let i = 0; i < 10; i++) process(new Float32Array(1024).fill(0.2));
  for (let i = 0; i < 23; i++) process(silence);
  assert.equal(audio, undefined);
  process(silence);
  const recognized = await service.drive({ action: "recognize", session, audio });
  assert.equal(recognized.speech, "你好助手，查询进度。");
  assert.equal(x.sent.length, 0);
  assert.equal(calls[0].url, "https://speech.example/v1/audio/transcriptions");
  assert.equal(calls[0].body.get("language"), "zh");
  assert.equal(calls[0].body.get("model"), "whisper-1");
  const wav = Buffer.from(await calls[0].body.get("file").arrayBuffer());
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
  assert.equal(wav.readUInt32LE(24), 16000);
  assert.equal(wav.readUInt32LE(40), wav.length - 44);
  await service.drive({ action: "say", session, words: "查询进度" });
  const turn = x.begin("assistant", [x.sent[0].id]);
  await service.turnEnded("assistant", x.end("assistant", turn, "完成了。" + "详细说明".repeat(30)), "completed");
  const reply = await service.drive({ action: "hear", session });
  assert.equal(reply.speech, "完成了。" + "详细说明".repeat(30) + ".");
  assert.equal(reply.audio, Buffer.from("mp3").toString("base64"));
  assert.equal(calls[1].url, "https://speech.example/v1/audio/speech");
  assert.deepEqual(JSON.parse(calls[1].body), { input: reply.speech, response_format: "mp3", voice: "sample", model: "tts-1" });
  for (const call of calls) {
    assert.equal(call.headers.Authorization, "Bearer server-secret");
    assert.equal(call.redirect, "error");
  }
  const long = "我们喜欢这样的做法，你觉得怎么样？" + "More details for the next step. ".repeat(35) + "最后一句。";
  await service.drive({ action: "say", session, words: "继续", deferAudio: true });
  const next = x.begin("assistant", [x.sent[1].id]);
  await service.turnEnded("assistant", x.end("assistant", next, long), "completed");
  const response = await service.drive({ action: "hear", session, deferAudio: true });
  assert.equal(response.speech, long);
  assert.ok(response.parts > 1);
  assert.equal(calls.length, 2);
  const part = index => service.drive({ action: "audio", session, call: response.call, part: index });
  for (let i = 0; i < response.parts; i++) assert.equal((await part(i)).audio, reply.audio);
  assert.equal(calls.slice(2).map(call => JSON.parse(call.body).input).join(""), long);
  await assert.rejects(part(response.parts));
  await assert.rejects(service.drive({ action: "audio", session, call: reply.call, part: 0 }));
  for (const [status, issue] of [[401, "auth"], [429, "busy"], [503, "service"], [504, "timeout"]]) {
    fetch.mock.mockImplementationOnce(async () => new Response("server-secret", { status }));
    const failure = await part(0);
    assert.equal(failure.issue, issue);
    assert.doesNotMatch(JSON.stringify(failure), /server-secret/);
  }
  assert.equal(x.sent.length, 2);
  await writeFile(config, JSON.stringify({ features: { voiceMode: { ...voiceMode, enabled: false }, dictation: { enabled: true, stt: site } } }));
  const fallback = await speechSettings(directory);
  assert.equal(fallback.stt?.apiKey, site.apiKey);
  assert.equal(fallback.tts, undefined);
  await writeFile(config, "{");
  assert.equal((await speechSettings(directory)).stt, undefined);
});

test("native taps capture one clip each, release before recognition and replay locally", async t => {
  const calls = [], played = [], listeners = new Map();
  let recording = false, releases = 0, starts = 0;
  let hold = false, interrupted = false;
  const mic = {
    async getMicrophonePermissionsAsync() { return { granted: true }; },
    async initialize() { return true; },
    isRecording: () => recording,
    isPlaying: () => false,
    startDictation() { starts++; return recording = true; },
    toggleRecording(on) { recording = on; },
    releaseAudioSession() { releases++; },
    addListener(name, listener) {
      listeners.set(name, listener);
      return { remove: () => listeners.delete(name) };
    },
  };
  const previous = globalThis.expo;
  globalThis.expo = { modules: { ExpoTwoWayAudio: mic } };
  t.after(() => { if (previous) globalThis.expo = previous; else delete globalThis.expo; });
  const car = drive(async input => {
    calls.push(input);
    if (input.action === "recognize") {
      assert.equal(recording, false);
      assert.equal(Buffer.from(input.audio, "base64").toString("ascii", 0, 4), "RIFF");
      return { speech: "查询进度" };
    }
    return { selected: "a", session: "s", stt: true, waiting: input.action === "say", audio: "bXAz", speech: "完成了。" };
  }, "a", undefined, () => {}, error => assert.equal(error, undefined), {}, {
    level() {},
    async playAudio(audio, signal) {
      played.push(audio);
      if (hold) await new Promise(resolve => signal.addEventListener("abort", () => {
        interrupted = true;
        resolve();
      }));
    },
  });
  await delay(0);
  assert.equal(starts, 0);
  for (let i = 0; i < 2; i++) {
    car.press();
    car.press();
    await delay(0);
    const loud = new Int16Array(8192).fill(8192);
    const bytes = new Uint8Array(loud.buffer);
    const emit = listeners.get("onMicrophoneData");
    emit({ data: bytes.subarray(0, 640) });
    emit({ data: bytes.subarray(640) });
    emit({ data: new Uint8Array(18 * BLOCK * 2) });
    assert.equal(recording, true);
    assert.equal(calls.filter(call => call.action === "recognize").length, i);
    emit({ data: bytes });
    emit({ data: new Uint8Array(24 * BLOCK * 2) });
    await delay(0);
    assert.equal(listeners.size, 0);
    assert.equal(releases, i + 1);
    const wav = Buffer.from(calls[1 + i * 3].audio, "base64").subarray(44);
    assert.deepEqual(wav.subarray((loud.length + 18 * BLOCK) * 2, (2 * loud.length + 18 * BLOCK) * 2), Buffer.from(loud.buffer));
  }
  car.repeat();
  await delay(0);
  assert.equal(starts, 2);
  assert.deepEqual(played, Array(3).fill({ base64: "bXAz", mimeType: "audio/mpeg" }));
  assert.equal(calls[2].words, "查询进度");
  hold = true;
  car.repeat();
  car.press();
  await delay(0);
  assert.equal(interrupted, true);
  assert.equal(starts, 2);
  hold = false;

  // Quiet speech followed by a partial block must survive a manual stop.
  car.press();
  await delay(0);
  const emit = listeners.get("onMicrophoneData");
  const quiet = new Int16Array(12200).fill(120);
  emit({ data: new Uint8Array(quiet.buffer) });
  car.press();
  car.press();
  emit({ data: new Uint8Array(30000) });
  await delay(0);
  assert.equal(recording, false);
  assert.equal(listeners.size, 0);
  assert.deepEqual(Buffer.from(calls[7].audio, "base64").subarray(44), Buffer.from(quiet.buffer));

  for (const data of [undefined, new Uint8Array(16000)]) {
    car.press();
    await delay(0);
    if (data) listeners.get("onMicrophoneData")({ data });
    car.press();
    assert.equal(recording, false);
    assert.equal(listeners.size, 0);
  }
  car.press();
  await delay(0);
  const cancelled = listeners.get("onMicrophoneData");
  cancelled({ data: new Uint8Array(new Int16Array(8192).fill(8192).buffer) });
  car.cancelRecording();
  cancelled({ data: new Uint8Array(24 * BLOCK * 2) });
  assert.equal(recording, false);
  assert.equal(listeners.size, 0);

  car.press();
  await delay(0);
  car.stop();
  assert.equal(recording, false);
  assert.equal(releases, 7);
  assert.deepEqual(calls.map(call => call.action), ["start", "recognize", "say", "hear", "recognize", "say", "hear", "recognize", "say", "hear", "stop"]);
});

test("browser retries a failed second clip once without sending the question again", async t => {
  const calls = [], played = [];
  let failures = 1;
  const car = drive(async input => {
    calls.push(input.action);
    if (input.action === "audio") {
      if (input.part === 1 && failures-- > 0) return { issue: "service" };
      return { audio: String(input.part) };
    }
    return { session: "s", selected: "a", speech: "Full answer.", call: 1, parts: 3 };
  }, "a", false, () => {}, () => {}, {
    webkitSpeechRecognition: class {
      start() { if (!calls.includes("say")) this.onresult({ results: [{ isFinal: true, 0: { transcript: "Hey assistant, go" } }] }); }
      abort() {}
    },
    Audio: class {
      constructor(src) { this.part = src.split(",")[1]; }
      async play() { played.push(this.part); this.onended(); }
      pause() {}
    },
  });
  t.after(() => car.stop());
  await delay(700);
  assert.deepEqual(played, ["0", "1", "2"]);
  assert.deepEqual(calls, ["start", "say", "audio", "audio", "audio", "audio"]);
});

test("only addressed speech sends, playback closes the microphone, repeat stays local and stop ends listening", async () => {
  let mic, voice, ended = false;
  const calls = [];
  class Recognition {
    start() { mic = this; }
    abort() { mic = undefined; this.onend(); }
    say(transcript) { this.onresult({ results: [{ isFinal: true, 0: { transcript } }] }); }
  }
  class Voice { constructor(text) { this.text = text; } }
  const car = drive(async input => {
    calls.push(input);
    return { selected: "a", session: "s", speech: "Ready.", waiting: false };
  }, "a", false, () => {}, () => { ended = true; }, {
    webkitSpeechRecognition: Recognition, SpeechSynthesisUtterance: Voice,
    speechSynthesis: { speak: v => { voice = v; }, cancel: () => {} },
  });
  await delay(0);
  const first = mic;
  mic.say("Background noise");
  mic.say("Hey assistant, check progress.");
  await delay(0);
  assert.equal(mic, undefined);
  first.say("Hey assistant, accidental echo");
  assert.equal(voice.text, "Ready.");
  voice.onend();
  await delay(500);
  mic.say("重复回答。");
  assert.equal(mic, undefined);
  voice.onend();
  await delay(500);
  mic.say("退出车载模式。");
  assert.equal(ended, true);
  assert.deepEqual(calls.map(c => c.action), ["start", "say", "stop"]);
  assert.equal(calls[1].words, "check progress");
  car.stop();
});

test("car mode uses Chinese Paseo recognition, pauses for playback and releases the microphone", async t => {
  const calls = [], statuses = [];
  let processor, player, stopped = false;
  class Context {
    sampleRate = 16000;
    async resume() {}
    async close() {}
    createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    createScriptProcessor() { return processor = { connect() {}, disconnect() {} }; }
  }
  class Audio {
    constructor(src) { this.src = src; player = this; }
    async play() {}
    pause() {}
  }
  const stream = { getTracks: () => [{ stop() { stopped = true; } }] };
  const oldContext = Object.getOwnPropertyDescriptor(globalThis, "AudioContext");
  const oldMedia = Object.getOwnPropertyDescriptor(navigator, "mediaDevices");
  t.after(() => {
    if (oldContext) Object.defineProperty(globalThis, "AudioContext", oldContext);
    else delete globalThis.AudioContext;
    if (oldMedia) Object.defineProperty(navigator, "mediaDevices", oldMedia);
    else delete navigator.mediaDevices;
  });
  Object.defineProperty(globalThis, "AudioContext", { value: Context, configurable: true });
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => stream }, configurable: true });
  const transcripts = ["旁边的谈话", "你好，助手，查询进度。", "退出车载模式。"];
  const car = drive(async input => {
    calls.push(input);
    if (input.action === "recognize") return { speech: transcripts.shift() };
    return { selected: "a", session: "s", stt: true, language: "zh", speech: "完成了。", audio: "bXAz", waiting: false };
  }, "a", true, status => { statuses.push(status); }, () => {}, { Audio }, undefined, undefined, 5);
  t.after(() => car.stop());
  await delay(0);
  const emit = (level: number) => {
    const samples = new Float32Array(BLOCK).fill(level);
    processor.onaudioprocess({ inputBuffer: { getChannelData: () => samples } });
  };
  for (let i = 0; i < 90; i++) emit(i % 20 === 19 ? 0.01 : 0.2);
  for (let i = 0; i < 24; i++) emit(0);
  assert.deepEqual(calls.map(c => c.action), ["start"]);
  assert.equal(statuses.at(-1), "录音超时，请分段说");

  async function utterance() {
    for (let i = 0; i < 34; i++) emit(i < 10 ? 0.2 : 0);
    await delay(0);
  }
  await utterance();
  await utterance();
  assert.equal(player.src, "data:audio/mpeg;base64,bXAz");
  await utterance();
  assert.equal(transcripts.length, 1);
  player.onended();
  await delay(500);
  await utterance();
  assert.deepEqual(calls.map(c => c.action), ["start", "recognize", "recognize", "say", "recognize", "stop"]);
  assert.equal(calls[3].words, "查询进度");
  assert.equal(stopped, true);
});

test("a slow speech request is picked up in short polls, and the set timeout ends it", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  assert.deepEqual(speechTimeouts.parse({}), { recognition: 110, synthesis: 45 });
  const { chats } = fakeChats(["assistant"]);
  const cars = new CarSessions();
  const site = { provider: "openai", baseUrl: "https://speech.example/v1", apiKey: "k" };
  const speech = async () => ({ stt: site, tts: undefined, language: "en-US" });
  t.after(() => cars.stop());
  const start = (recognition: number) => cars.drive({ action: "start", agentId: "assistant", timeouts: { recognition, synthesis: 45 } }, { chats, speech });
  const audio = Buffer.alloc(120, 1).toString("base64");
  const { session } = await start(60);
  let calls = 0, answer;
  t.mock.method(globalThis, "fetch", (_url, options) => {
    calls++;
    return new Promise((resolve, reject) => {
      answer = () => resolve(Response.json({ text: "hello" }));
      options.signal.addEventListener("abort", () => reject(options.signal.reason));
    });
  });
  const pending = cars.drive({ action: "recognize", session, audio });
  t.mock.timers.tick(20000);
  const first = await pending;
  assert.equal(typeof first.ticket, "string");
  assert.equal(calls, 1);
  answer();
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
  const result = await cars.drive({ action: "poll", session, ticket: first.ticket });
  assert.equal(result.speech, "hello");
  assert.equal(calls, 1);
  await assert.rejects(cars.drive({ action: "poll", session, ticket: randomUUID() }));

  let aborted = false;
  t.mock.method(globalThis, "fetch", (_url, options) => new Promise((_, reject) => {
    options.signal.addEventListener("abort", () => { aborted = true; reject(options.signal.reason); });
  }));
  const second = await start(5);
  const late = cars.drive({ action: "recognize", session: second.session, audio });
  t.mock.timers.tick(5000);
  assert.equal((await late).issue, "timeout");
  assert.equal(aborted, true);
});

test("native recording preserves longer clips and discards audio at the set limit", () => {
  assert.equal(recordingSeconds.parse(undefined), 60);
  assert.equal(recordingSeconds.safeParse(4).success, false);
  assert.equal(recordingSeconds.safeParse(121).success, false);
  const samples = (audio: string) => Buffer.from(audio, "base64").length - 44 >> 1;
  const speak = (maxSeconds: number) => {
    const clips = [];
    const process = segment(data => { clips.push(data); }, true, maxSeconds);
    // A steady tone would be learned as road noise, so the voice dips now and then like a real one.
    const loud = new Float32Array(BLOCK).fill(0.4), dip = new Float32Array(BLOCK).fill(0.01), quiet = new Float32Array(BLOCK);
    for (let i = 0; i < Math.ceil(RATE * 25 / BLOCK) && !clips.length; i++) process(i % 20 === 19 ? dip : loud);
    for (let i = 0; i < 24 && !clips.length; i++) process(quiet);
    assert.equal(clips.length, 1);
    return clips[0];
  };
  const long = samples(speak(30)) / RATE;
  assert.ok(long > 26.5 && long < 26.7, `sent ${long} seconds`);
  assert.equal(speak(20), undefined);
  assert.equal(speak(5), undefined);
});
