import { recordOnce } from "./native-microphone.ts";
import { canRecord, microphone } from "./microphone.ts";
import { recordingSeconds, type AudioIssue, type Drive, type SpeechTimeouts } from "../shared/contract.ts";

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
type Reply = { ticket?: string; issue?: AudioIssue; call?: number; parts?: number; session: string; stt?: boolean; language?: string; selected?: string; speech: string; audio?: string; waiting: boolean; accepted?: boolean };
const issueText: Record<AudioIssue, string> = {
  auth: "语音服务认证失败，请检查密钥",
  busy: "语音服务限流，请稍后重试",
  timeout: "语音合成超时",
  service: "语音服务暂时不可用",
  invalid: "语音服务未返回有效音频",
  network: "无法连接语音服务",
  request: "语音服务拒绝请求，请检查语音配置",
};
type Rpc = (input: Drive) => Promise<Reply>;
type Native = {
  level(value: number): void;
  playAudio(source: { base64: string; mimeType: string }, signal: AbortSignal): Promise<void>;
};
export const browser = globalThis as Browser;
export function drive(rpc: Rpc, selected: string, stt: boolean | undefined, show: (status: string, canRepeat?: boolean, text?: string, ready?: boolean, retry?: boolean) => void, exit: (error?: string) => void, host = browser, native?: Native, timeouts?: SpeechTimeouts, recordSeconds = recordingSeconds.parse(undefined)) {
  let capture: ReturnType<typeof recordOnce> | undefined;
  let language = "en-US";
  let recorder: Awaited<ReturnType<typeof microphone>> | undefined;
  let generation = 0;
  const Recognizer = (host.SpeechRecognition || host.webkitSpeechRecognition)!;
  const Voice = host.SpeechSynthesisUtterance!;
  let session = "", ended = false, waiting = false;
  let mic: Recognition | undefined, last: Reply | undefined;
  let audio: InstanceType<NonNullable<Browser["Audio"]>> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let playback: AbortController | undefined;
  let clips: string[] = [];
  let retryPart: number | undefined;
  const awake = host.navigator?.wakeLock?.request("screen").catch(() => undefined);

  async function speechRequest(input: Extract<Drive, { action: "audio" | "recognize" }>, signal?: AbortSignal) {
    let reply = await rpc(input);
    while (reply.ticket && !ended && !signal?.aborted) {
      reply = await rpc({ action: "poll", session, ticket: reply.ticket });
    }
    return reply;
  }

  function quiet() {
    generation++;
    capture?.close();
    capture = undefined;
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
    interrupt();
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

  function listen(notice?: string) {
    if (ended || mic) return;
    if (host.document?.hidden) return stop();
    if (recorder) {
      const id = ++generation;
      recorder.listen(async audio => {
        recorder?.pause();
        if (!audio) return listen("录音超时，请分段说");
        if (!waiting) show("正在识别");
        try {
          const reply = await speechRequest({ action: "recognize", session, audio });
          if (id !== generation || ended) return;
          if (reply.issue === "timeout") return stop("语音识别超时，请重试");
          command(reply.speech);
          if (id === generation && !ended) listen();
        } catch { if (id === generation) stop("Paseo couldn’t transcribe the audio. Check speech settings."); }
      }, recordSeconds);
      show(waiting ? "Waiting for Paseo" : (notice ?? "Listening"), !!last && !waiting);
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

  function interrupt() {
    if (!playback) return;
    playback.abort();
    playback = undefined;
    if (audio) audio.pause();
    else if (!native) host.speechSynthesis?.cancel();
    audio = undefined;
    if (ended) return;
    if (native) ready();
    else listen();
  }

  function playClip(base64: string, signal: AbortSignal) {
    if (native) return native.playAudio({ base64, mimeType: "audio/mpeg" }, signal);
    return new Promise<void>((resolve, reject) => {
      const player = audio = new host.Audio!("data:audio/mpeg;base64," + base64);
      player.onended = resolve;
      player.onerror = () => reject(new Error("Playback failed"));
      void player.play().catch(reject);
    });
  }

  async function speak(reply: Reply, retry = false) {
    quiet();
    playback = new AbortController();
    const { signal } = playback;
    const cache = reply === last ? clips : [];
    const count = reply.parts || 1;
    let played = retry ? (retryPart ?? 0) : 0;
    retryPart = undefined;
    const load = async (part: number): Promise<AudioIssue | undefined> => {
      if (cache[part] || !reply.call || !reply.parts) return;
      let issue: AudioIssue | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (issue === "auth" || issue === "request" || issue === "busy") break;
        if (attempt) {
          if (native && played === part && !signal.aborted) show("正在重试语音合成", false, reply.speech);
          await new Promise(resolve => setTimeout(resolve, 600));
        }
        if (signal.aborted) return;
        try {
          const chunk = await speechRequest({ action: "audio", session, call: reply.call, part }, signal);
          if (chunk.audio) {
            cache[part] = chunk.audio;
            return;
          }
          issue = chunk.issue ?? "invalid";
        } catch { issue = "network"; }
      }
      return issue;
    };
    let issue: AudioIssue | undefined;
    try {
      if (!cache[played] && native) show("正在合成语音", false, reply.speech);
      if (!native) show("Speaking");
      if (!cache[played] && reply.parts) issue = await load(played);
      while (!signal.aborted && played < count) {
        const clip = cache[played];
        if (!clip || (!native && !host.Audio)) throw new Error("Audio unavailable");
        if (native) show("正在朗读", false, reply.speech);
        const next = played + 1;
        const pending = next < count ? load(next) : undefined;
        await playClip(clip, signal);
        if (signal.aborted) return;
        audio = undefined;
        played++;
        issue = await pending;
      }
    } catch {
      if (signal.aborted) return;
      if (native) {
        if (!reply.audio && !reply.parts) return ready("请在 Paseo 中启用语音合成");
        retryPart = played;
        return ready(issue ? issueText[issue] : "音频播放失败");
      }
      if (played) return stop("Playback interrupted. Check the chat for the rest.");
      try {
        await new Promise<void>((resolve, reject) => {
          const voice = new Voice(reply.speech);
          voice.lang = /[\u3400-\u9fff]/.test(reply.speech) ? "zh-CN" : language;
          voice.onend = resolve;
          voice.onerror = () => reject(new Error("Playback failed"));
          host.speechSynthesis!.speak(voice);
        });
      } catch { if (!signal.aborted) stop("Couldn’t play the reply. Check the chat in Paseo."); return; }
    }
    if (signal.aborted) return;
    if (native) return ready();
    playback = undefined;
    audio = undefined;
    timer = setTimeout(listen, 450);
  }

  async function send(words: string) {
    if (words.length > 2000) return speak({ session, speech: "Too long. Please say it in parts.", waiting: false });
    waiting = true;
    show(native ? "正在思考" : "Waiting for Paseo", false, native ? words : undefined);
    try {
      let reply = await rpc({ action: "say", session, words, deferAudio: true });
      while (!ended && reply.waiting) reply = await rpc({ action: "hear", session, deferAudio: true });
      if (ended) return;
      waiting = false;
      clips = reply.audio ? [reply.audio] : [];
      last = reply;
      void speak(reply);
    } catch { stop(native ? "连接中断，请回会话确认发送结果" : "Connection lost. Check Paseo to see whether your message arrived."); }
  }

  function repeat() {
    if (last && !waiting && !ended && !playback) void speak(last, retryPart !== undefined);
  }

  host.document?.addEventListener("visibilitychange", hidden);
  async function start() {
    const reply = await rpc({ action: "start", ...(stt === undefined && { agentId: selected }), ...(timeouts && { timeouts }) });
    language = reply.language ?? "en-US";
    session = reply.session;
    if (ended) return void rpc({ action: "stop", session }).catch(() => {});
    if (stt !== undefined && !!reply.stt !== stt) return stop("Speech settings changed. Reopen Settings and try again.");
    if (reply.selected !== selected) return stop("The selected chat changed. Choose a chat again.");
    if (native) {
      if (!reply.stt) return stop("请在 Paseo 中启用语音识别");
      return ready();
    }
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
  function ready(status = "点击说话") {
    playback = undefined;
    waiting = false;
    if (!ended) show(status, !!last?.audio || !!last?.parts, last?.speech, true, retryPart !== undefined);
  }

  function press() {
    if (playback) return interrupt();
    if (capture) return capture.submit();
    if (!native || !session || ended || waiting) return;
    waiting = true;
    show("准备录音");
    capture = recordOnce(() => show("正在听"), native.level, async (audio, error) => {
      capture = undefined;
      if (!audio) return ready(error);
      show("正在识别");
      try {
        const result = await speechRequest({ action: "recognize", session, audio });
        if (ended) return;
        if (result.issue === "timeout") return ready("语音识别超时，请重试");
        const words = result.speech.trim();
        if (!words) return ready("没听清，请再说一次");
        if (words.length > 2000) return ready("内容太长，请分段说");
        await send(words);
      } catch { ready("识别失败，请重试"); }
    }, recordSeconds);
  }
  function cancelRecording() {
    if (!capture) return;
    quiet();
    ready();
  }

  return { stop, repeat, press, interrupt, cancelRecording };
}
