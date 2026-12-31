type Player = {
  play(): void;
  pause(): void;
  remove(): void;
  addListener(event: "playbackStatusUpdate", callback: (s: {
    playbackState: string; didJustFinish: boolean; error?: string;
  }) => void): { remove(): void };
};
type Modules = {
  ExpoAudio?: {
    setAudioModeAsync(options: object): Promise<void>;
    AudioPlayer: new (source: { uri: string }, interval: number, keepActive: boolean, buffer: number) => Player;
  };
  FileSystem?: {
    cacheDirectory: string;
    FileSystemFile: new (uri: string) => {
      exists: boolean; delete(): void; write(data: string, options: { encoding: string }): void;
    };
  };
};

let serial = 0;

// Paseo's playAudio has no per-call stop handle. Own just this clip on the same Expo backend.
export async function playNative(base64: string, signal: AbortSignal) {
  const modules = (globalThis as { expo?: { modules?: Modules } }).expo?.modules;
  const audio = modules?.ExpoAudio, fs = modules?.FileSystem;
  if (!audio?.AudioPlayer || !fs?.FileSystemFile) throw new Error("Player unavailable");
  await audio.setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: "duckOthers" });
  if (signal.aborted) return;
  const uri = fs.cacheDirectory.replace(/\/?$/, "/") + `car-${Date.now()}-${serial++}.mp3`;
  const file = new fs.FileSystemFile(uri);
  try {
    file.write(base64, { encoding: "base64" });
    const player = new audio.AudioPlayer({ uri }, 100, false, 0);
    let subscription: { remove(): void } | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stop: () => void = () => {};
    try {
      await new Promise<void>((resolve, reject) => {
        stop = () => { player.pause(); resolve(); };
        signal.addEventListener("abort", stop, { once: true });
        const fail = () => reject(new Error("Playback failed"));
        timer = setTimeout(fail, 150000);
        subscription = player.addListener("playbackStatusUpdate", status => {
          if (status.error || status.playbackState === "error" || status.playbackState === "failed") fail();
          else if (status.didJustFinish) resolve();
        });
        player.play();
      });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", stop);
      subscription?.remove();
      player.remove();
    }
  } finally {
    if (file.exists) file.delete();
  }
}
