import { defineSettings } from "@getpaseo/plugin";
import { useSettings } from "@getpaseo/plugin/client";
import { recordingSeconds, speechTimeouts } from "../shared/contract.ts";
import { z } from "zod";

const display = defineSettings({
  id: "display", scope: "device", version: 1,
  schema: z.object({ timeouts: speechTimeouts.optional(), recordSeconds: recordingSeconds, language: z.enum(["en", "zh"]).default("en") }),
});

export function useDisplay() {
  const settings = useSettings(display);
  const zh = settings.status === "ready" && settings.values.language === "zh";
  return { settings, zh };
}

const english: Record<string, string> = {
  "连接中": "Connecting…",
  "点击说话": "Tap to speak",
  "准备录音": "Starting microphone…",
  "正在听": "Listening",
  "语音识别超时，请重试": "Transcription timed out. Try again.",
  "正在识别": "Transcribing…",
  "正在思考": "Thinking…",
  "正在朗读": "Reading aloud",
  "请在 Paseo 中启用语音合成": "Enable text-to-speech in Paseo.",
  "音频播放失败": "Audio playback failed.",
  "正在合成语音": "Preparing audio…",
  "正在重试语音合成": "Retrying speech synthesis…",
  "语音服务认证失败，请检查密钥": "Speech authentication failed. Check the API key.",
  "语音服务限流，请稍后重试": "Speech rate limit reached. Try again later.",
  "语音合成超时": "Speech synthesis timed out.",
  "语音服务暂时不可用": "Speech service temporarily unavailable.",
  "语音服务未返回有效音频": "Speech service returned invalid audio.",
  "无法连接语音服务": "Can’t reach the speech service.",
  "语音服务拒绝请求，请检查语音配置": "Request rejected. Check speech settings.",
  "连接中断，请回会话确认发送结果": "Connection lost. Check the chat for delivery.",
  "请在 Paseo 中启用语音识别": "Enable speech recognition in Paseo.",
  "没听清，请再说一次": "Please say that again.",
  "内容太长，请分段说": "Try a shorter message.",
  "识别失败，请重试": "Transcription failed. Try again.",
  "未收到麦克风音频，请重试": "No microphone input. Try again.",
  "录音太短或没有声音，请重试": "Too short or silent. Try again.",
  "当前 Paseo 未提供原生录音模块": "Recording unavailable in this Paseo app.",
  "请允许 Paseo 使用麦克风": "Allow microphone access for Paseo.",
  "音频初始化失败": "Couldn’t initialize audio.",
  "请先结束其他录音或播放": "Stop other recording or playback first.",
  "录音中断，请重试": "Recording interrupted. Try again.",
  "录音启动失败，请重试": "Couldn’t start recording. Try again.",
  "录音超时，请分段说": "Time is up. Try a shorter message.",
  "原生录音接口调用失败": "Microphone unavailable.",
};

const chinese: Record<string, string> = {
  "Starting": "正在启动",
  "Listening": "正在听",
  "Waiting for Paseo": "等待回复",
  "Speaking": "正在朗读",
  "Couldn’t start car mode. Check your connection to Paseo.": "启动失败，请检查 Paseo 连接",
  "The selected chat changed. Choose a chat again.": "会话已切换，请重新选择",
  "Speech settings changed. Reopen Settings and try again.": "语音配置已更改，请重新打开设置",
  "Connection lost. Check Paseo to see whether your message arrived.": "连接中断，请回会话确认发送结果",
  "Microphone unavailable. Check speech support and microphone access.": "麦克风不可用，请检查录音权限和语音支持",
  "Couldn’t start the microphone.": "无法启动麦克风",
  "Paseo couldn’t transcribe the audio. Check speech settings.": "转写失败，请检查语音配置",
  "Open Paseo over HTTPS in a browser with microphone support.": "请使用支持麦克风的浏览器，通过 HTTPS 打开 Paseo",
  "Allow microphone access for this site in your browser.": "请在浏览器中允许此网站使用麦克风",
  "Couldn’t open the microphone. Check the input device and close any other recording.": "请检查输入设备并结束其他录音",
  "Playback interrupted. Check the chat for the rest.": "朗读中断，请在会话中查看全文",
  "Couldn’t play the reply. Check the chat in Paseo.": "朗读失败，请在会话中查看回复",
};

export function statusLabel(status: string, zh: boolean) {
  return (zh ? chinese : english)[status] ?? status;
}
