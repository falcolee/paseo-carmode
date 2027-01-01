export const RATE = 16000, BLOCK = 1024;
export const AUTO_SEND_SECONDS = 1.5;
type Stream = { getTracks(): { stop(): void }[] };
type Processor = {
  onaudioprocess: (event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void;
  connect(destination: unknown): void;
  disconnect(): void;
};
type Context = {
  sampleRate: number;
  destination: unknown;
  createMediaStreamSource(stream: Stream): { connect(node: Processor): void; disconnect(): void };
  createScriptProcessor(size: number, input: number, output: number): Processor;
  resume(): Promise<void>;
  close(): Promise<void>;
};
const web = globalThis as unknown as {
  AudioContext?: new (options: { sampleRate: number }) => Context;
  navigator?: { mediaDevices?: { getUserMedia(options: object): Promise<Stream> } };
};
export const canRecord = !!(web.AudioContext && web.navigator?.mediaDevices?.getUserMedia);

function wav(samples: Int16Array): string {
  const bytes = new Uint8Array(44 + samples.byteLength);
  const header = new DataView(bytes.buffer);
  function ascii(offset: number, text: string) {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  }
  ascii(0, "RIFF....WAVEfmt ");
  header.setUint32(4, bytes.length - 8, true);
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, RATE, true);
  header.setUint32(28, RATE * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  ascii(36, "data");
  header.setUint32(40, samples.byteLength, true);
  for (let i = 0; i < samples.length; i++) header.setInt16(44 + i * 2, samples[i], true);
  // Hermes builds may lack btoa.
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let encoded = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const value = bytes[i] << 16 | (bytes[i + 1] ?? 0) << 8 | (bytes[i + 2] ?? 0);
    encoded += alphabet[value >>> 18] + alphabet[value >>> 12 & 63];
    encoded += i + 1 < bytes.length ? alphabet[value >>> 6 & 63] : "=";
    encoded += i + 2 < bytes.length ? alphabet[value & 63] : "=";
  }
  return encoded;
}

// Web keeps a short pre-roll. A tapped recording keeps quiet speech too, for manual submission.
export function segment(ready: (audio?: string) => void, tapped: boolean, maxSeconds: number) {
  const limit = RATE * maxSeconds;
  const samples = new Int16Array(limit);
  let length = 0, voiced = 0, silence = 0, noise = 0.004;
  let floor = 1, blocks = 0;
  function process(block: Float32Array) {
    let power = 0;
    for (const sample of block) power += sample * sample;
    const rms = Math.sqrt(power / block.length);
    // Relearn steady road noise even if it was above the initial threshold.
    floor = Math.min(floor, rms);
    if (++blocks === 32) {
      noise = floor;
      floor = 1;
      blocks = 0;
    }
    if (rms > Math.max(0.012, noise * 2.5)) {
      voiced += block.length;
      silence = 0;
    } else {
      noise = noise * 0.9 + rms * 0.1;
      silence += block.length;
    }
    for (let i = 0; i < block.length && length < limit; i++) {
      samples[length++] = Math.max(-32768, Math.min(32767, block[i] * 32768));
    }
    if (tapped && length === limit) {
      ready();
    } else if (voiced && silence >= RATE * AUTO_SEND_SECONDS) {
      // Web waits out an overlong utterance so its tail cannot start another clip.
      if (length === limit) ready();
      else if (voiced > RATE * 0.2) ready(wav(samples.subarray(0, length)));
      if (!tapped) length = 0;
      voiced = silence = 0;
    } else if (!tapped && !voiced && length > RATE / 4) {
      samples.copyWithin(0, length - RATE / 4, length);
      length = RATE / 4;
    }
  }
  process.finish = () => {
    if (length < RATE * 0.2) return;
    const clip = samples.subarray(0, length);
    if (clip.some(sample => Math.abs(sample) > 32)) return wav(clip);
  };
  return process;
}

export async function microphone() {
  const AudioContext = web.AudioContext!;
  const context = new AudioContext({ sampleRate: RATE });
  let stream: Stream | undefined;
  function close() {
    stream?.getTracks().forEach(track => track.stop());
    void context.close().catch(() => {});
  }
  try {
    if (context.sampleRate !== RATE) throw new Error("Unsupported audio sample rate.");
    await context.resume();
    stream = await web.navigator!.mediaDevices!.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const source = context.createMediaStreamSource(stream);
    const node = context.createScriptProcessor(BLOCK, 1, 1);
    source.connect(node);
    node.connect(context.destination);
    let process: ((block: Float32Array) => void) | undefined;
    node.onaudioprocess = event => process?.(event.inputBuffer.getChannelData(0));
    return {
      listen(ready: (audio?: string) => void, maxSeconds: number) { process = segment(ready, false, maxSeconds); },
      pause() { process = undefined; },
      close() { process = undefined; node.disconnect(); source.disconnect(); close(); },
    };
  } catch (error) { close(); throw error; }
}
