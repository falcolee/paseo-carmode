import { BLOCK, segment } from "./microphone.ts";

// Paseo's bundled Expo module. The plugin SDK only exposes playback.
type NativeAudio = {
  getMicrophonePermissionsAsync(): Promise<{ granted: boolean }>;
  requestMicrophonePermissionsAsync(): Promise<{ granted: boolean }>;
  initialize(): Promise<boolean>;
  isRecording(): boolean;
  isPlaying(): boolean;
  startDictation?(): boolean;
  toggleRecording(on: boolean): boolean;
  releaseAudioSession(): void;
  addListener(name: string, handler: (event: { data: Uint8Array | boolean }) => void): { remove(): void };
};

export function recordOnce(started: () => void, level: (value: number) => void, done: (audio?: string, error?: string) => void, maxSeconds: number) {
  const host = globalThis as { expo?: { modules?: { ExpoTwoWayAudio?: NativeAudio } } };
  const mic = host.expo?.modules?.ExpoTwoWayAudio;
  const listeners: { remove(): void }[] = [];
  let closed = false, recording = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    for (const listener of listeners) listener.remove();
    if (mic && recording) {
      mic.toggleRecording(false);
      mic.releaseAudioSession();
    }
  }
  function finish(audio?: string, error?: string) {
    if (closed) return;
    close();
    done(audio, error);
  }

  const block = new Float32Array(BLOCK);
  const timedOut = "录音超时，请分段说";
  const process = segment(audio => finish(audio, audio ? undefined : timedOut), true, maxSeconds);
  let used = 0, peak = 0, received = false;
  function submit() {
    if (closed || !recording) return;
    if (!received) return finish(undefined, "未收到麦克风音频，请重试");
    if (used) process(block.subarray(0, used));
    if (closed) return;
    const audio = process.finish();
    finish(audio, audio ? undefined : "录音太短或没有声音，请重试");
  }

  async function start() {
    if (closed) return;
    if (!mic?.addListener || !mic.initialize) return finish(undefined, "当前 Paseo 未提供原生录音模块");
    let permission = await mic.getMicrophonePermissionsAsync();
    if (!permission.granted && !closed) permission = await mic.requestMicrophonePermissionsAsync();
    if (closed) return;
    if (!permission.granted) return finish(undefined, "请允许 Paseo 使用麦克风");
    if (!await mic.initialize() || closed) return finish(undefined, "音频初始化失败");
    if (mic.isRecording() || mic.isPlaying()) return finish(undefined, "请先结束其他录音或播放");

    listeners.push(mic.addListener("onMicrophoneData", ({ data }) => {
      if (!recording || closed || typeof data === "boolean") return;
      const pcm = new DataView(data.buffer, data.byteOffset, data.byteLength);
      if (pcm.byteLength >= 2) received = true;
      for (let i = 0; !closed && i + 1 < pcm.byteLength; i += 2) {
        const sample = pcm.getInt16(i, true) / 32768;
        peak = Math.max(peak, Math.abs(sample));
        block[used++] = sample;
        if (used === BLOCK) {
          level(Math.min(1, peak * 4));
          used = peak = 0;
          process(block);
        }
      }
    }));
    const interrupted = () => finish(undefined, "录音中断，请重试");
    listeners.push(mic.addListener("onAudioInterruption", interrupted));
    listeners.push(mic.addListener("onRecordingChange", ({ data }) => {
      if (recording && data === false) interrupted();
    }));
    recording = mic.startDictation ? mic.startDictation() : mic.toggleRecording(true);
    if (!recording) return finish(undefined, "录音启动失败，请重试");
    level(0);
    started();
    timer = setTimeout(() => finish(undefined, received ? timedOut : "未收到麦克风音频，请重试"), maxSeconds * 1000);
  }
  void Promise.resolve().then(start).catch(() => finish(undefined, "原生录音接口调用失败"));
  return { close, submit };
}
