import { canRecord, microphone } from "./microphone.ts";
import type { Drive } from "../shared/contract.ts";

type Recognition = {
  lang: string;
  start(): void;
  abort(): void;
  onresult(event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }): void;
  onerror(event: { error: string }): void;
  onend(): void;
};
type Utterance = { lang: string; onend(): void; onerror(): void };
type Browser = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
  speechSynthesis?: { speak(words: Utterance): void; cancel(): void };
  SpeechSynthesisUtterance?: new (text: string) => Utterance;
  Audio?: new (src: string) => { play(): Promise<void>; pause(): void; onended(): void; onerror(): void };
  navigator?: { wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> } };
  document?: { hidden: boolean; addEventListener(name: string, fn: () => void): void; removeEventListener(name: string, fn: () => void): void };
};
type Reply = { session: string; stt?: boolean; language?: string; selected?: string; speech: string; audio?: string; waiting: boolean; accepted?: boolean };
type Rpc = (input: Drive) => Promise<Reply>;
type DictatedDraft = {
  words: string;
  accepted(words: string): void;
  playAudio(source: { base64: string; mimeType: string }): Promise<void>;
};
export const browser = globalThis as Browser;
export const supported = (stt: boolean) => !!((stt ? canRecord : browser.SpeechRecognition || browser.webkitSpeechRecognition)
  && browser.speechSynthesis && browser.SpeechSynthesisUtterance);

export function drive(rpc: Rpc, selected: string, stt: boolean | undefined, show: (status: string, canRepeat?: boolean) => void, exit: (error?: string) => void, host = browser, draft?: DictatedDraft) {
  let language = "en-US";
  let recorder: Awaited<ReturnType<typeof microphone>> | undefined;
  let generation = 0;
  const Recognizer = (host.SpeechRecognition || host.webkitSpeechRecognition)!;
  const Voice = host.SpeechSynthesisUtterance!;
  let session = "", ended = false, waiting = false;
  let mic: Recognition | undefined, last: Reply | undefined;
  let audio: InstanceType<NonNullable<Browser["Audio"]>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let playback = 0, speaking = false;
  const awake = host.navigator?.wakeLock?.request("screen").catch(() => undefined);

  function quiet() {
    generation++;
    recorder?.pause();
    clearTimeout(timer);
    const current = mic;
    mic = undefined;
    current?.abort();
  }

  function stop(error?: string) {
    if (ended) return;
    ended = true;
    quiet();
    recorder?.close();
    void awake?.then(lock => lock?.release()).catch(() => {});
    if (audio) audio.pause();
    if (speaking && !draft) host.speechSynthesis!.cancel();
    host.document?.removeEventListener("visibilitychange", hidden);
    if (session) void rpc({ action: "stop", session }).catch(() => {});
    exit(error);
  }

  function hidden() {
    if (host.document?.hidden) stop();
  }

  function command(transcript: string) {
    const text = transcript.trim().replace(/[。！？.!?]+$/, "");
    const words = text.replace(/^(?:hey assistant[,， ]+|你好[，, ]*助手[，,。 ]*)/i, "").trim();
    if (/^((stop|exit) car mode|退出车载模式|停止车载模式)$/i.test(words)) return stop();
    if (waiting) return;
    if (/^(repeat reply|重复回答|再说一遍)$/i.test(words)) return repeat();
    if (words && words !== text) void send(words);
  }

  function listen() {
    if (ended || mic) return;
    if (host.document?.hidden) return stop();
    if (recorder) {
      const id = ++generation;
      recorder.listen(async audio => {
        recorder?.pause();
        try {
          const reply = await rpc({ action: "recognize", session, audio });
          if (id !== generation || ended) return;
          command(reply.speech);
          if (id === generation && !ended) listen();
        } catch { if (id === generation) stop("Paseo couldn’t transcribe the audio. Check speech settings."); }
      });
      show(waiting ? "Waiting for Paseo" : "Listening", !!last && !waiting);
      return;
    }
    try {
      const current = mic = new Recognizer();
      current.lang = language;
      current.onresult = event => {
        if (current !== mic || !event.results[0]?.isFinal) return;
        command(event.results[0][0].transcript);
      };
      current.onerror = event => {
        if (current === mic && event.error !== "no-speech") stop("Microphone unavailable. Check speech support and microphone access.");
      };
      current.onend = () => {
        if (mic !== current) return;
        mic = undefined;
        timer = setTimeout(listen, 350);
      };
      current.start();
      show(waiting ? "Waiting for Paseo" : "Listening", !!last && !waiting);
    } catch { stop("Couldn’t start the microphone."); }
  }

  function speak(reply: Reply) {
    quiet();
    show("Speaking");
    const id = ++playback;
    if (draft) {
      if (!reply.audio) return stop("Open the chat to check the result. Paseo returned no audio. Check its speech synthesis settings.");
      speaking = true;
      void draft.playAudio({ base64: reply.audio, mimeType: "audio/mpeg" }).then(() => {
        speaking = false;
        if (!ended && id === playback) show("Playback finished", true);
      }).catch(() => stop("Paseo couldn’t play the audio. Check the chat for the reply."));
      return;
    }
    let finished = false;
    function done() {
      if (ended || finished || id !== playback) return;
      finished = true;
      speaking = false;
      audio = undefined;
      timer = setTimeout(listen, 450);
    }
    function fallback() {
      if (ended || finished || id !== playback) return;
      try {
        const voice = new Voice(reply.speech);
        voice.lang = /[\u3400-\u9fff]/.test(reply.speech) ? "zh-CN" : language;
        voice.onend = done;
        voice.onerror = () => { if (id === playback) stop("Couldn’t play the reply. Check the chat in Paseo."); };
        speaking = true;
        host.speechSynthesis!.speak(voice);
      } catch { stop("Speech playback is unavailable."); }
    }
    if (!reply.audio || !host.Audio) return fallback();
    try {
      const player = audio = new host.Audio("data:audio/mpeg;base64," + reply.audio);
      player.onended = done;
      player.onerror = () => {
        if (audio !== player) return;
        audio = undefined;
        fallback();
      };
      void player.play().catch(player.onerror);
    } catch { fallback(); }
  }

  async function send(words: string) {
    if (words.length > 2000) return speak({ session, speech: "Too long. Please say it in parts.", waiting: false });
    waiting = true;
    show("Waiting for Paseo");
    try {
      let reply = await rpc({ action: "say", session, words });
      if (!ended && reply.accepted) draft?.accepted(words);
      while (!ended && reply.waiting) reply = await rpc({ action: "hear", session });
      if (ended) return;
      waiting = false;
      last = reply;
      speak(reply);
    } catch { stop("Connection lost. Check Paseo to see whether your message arrived."); }
  }

  function repeat() {
    if (last && !waiting && !ended && !speaking) speak(last);
  }

  host.document?.addEventListener("visibilitychange", hidden);
  async function start() {
    const reply = await rpc(stt === undefined ? { action: "start", agentId: selected } : { action: "start" });
    language = reply.language ?? "en-US";
    session = reply.session;
    if (ended) return void rpc({ action: "stop", session }).catch(() => {});
    if (stt !== undefined && !!reply.stt !== stt) return stop("Speech settings changed. Reopen Settings and try again.");
    if (reply.selected !== selected) return stop("The selected chat changed. Choose a chat again.");
    if (draft) return send(draft.words);
    if (reply.stt) {
      try { recorder = await microphone(); }
      catch (error) {
        if (!canRecord) return stop("Open Paseo over HTTPS in a browser with microphone support.");
        if (error instanceof Error && error.name === "NotAllowedError") return stop("Allow microphone access for this site in your browser.");
        return stop("Couldn’t open the microphone. Check the input device and close any other recording.");
      }
      if (ended) return recorder.close();
    }
    listen();
  }
  void start().catch(() => stop("Couldn’t start car mode. Check your connection to Paseo."));
  function submit(words: string) {
    if (draft && session && !ended && !speaking && !waiting && words.trim() && words.length <= 2000) void send(words);
  }
  return { stop, repeat, submit };
}
