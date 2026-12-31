import { playNative } from "./native-playback";
import { useEffect, useRef, useState } from "react";
import { AppState, Modal, SafeAreaView, useWindowDimensions, Platform, Pressable, Text, View } from "react-native";
import { useAgent, useRpc, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon } from "@getpaseo/plugin/client/ui";
import { carRpc, type View as Settings } from "../shared/contract.ts";
import { Card, Group, useKit, type Kit } from "./parts";
import { isLight, withAlpha } from "./theme";
import { statusLabel, useDisplay } from "./language";
import { drive, supported } from "./drive";

const native = Platform.OS === "ios" || Platform.OS === "android";
export function carTip(zh: boolean) {
  if (native) return zh ? "在会话中打开车载模式，点麦克风说话。再点一次或停顿后自动发送并朗读回复。"
    : "Open Car mode in a chat and tap the mic. Tap again or pause to send and hear the reply.";
  return zh ? "点击会话输入框上方的车载模式。" : "Open a chat and tap Car mode above the message box.";
}

export function CarPill(props: PluginComposerPillItemProps) {
  const [active, setActive] = useState(false);
  const { zh } = useDisplay();
  if (active) return <Dashboard key={props.agentId} {...props} close={() => setActive(false)} />;
  return <ComposerPill label={zh ? "车载模式" : "Car mode"} icon="Car" onPress={() => native ? setActive(true) : props.openPopover(CarPopover)} />;
}

function Dashboard({ agentId, close, theme }: PluginComposerPillItemProps & { close: () => void }) {
  const { zh } = useDisplay();
  const palette = theme.colors;
  const colors = isLight(palette) ? {
    ...palette, surface0: palette.foreground, foreground: palette.surface0,
    surface2: withAlpha(palette.surface0, 0.1), foregroundMuted: withAlpha(palette.surface0, 0.72),
  } : palette;
  const title = useAgent(agentId, agent => agent.title);
  const rpc = useRpc(carRpc);
  const current = useRef<ReturnType<typeof drive> | null>(null);
  const [state, update] = useState({ status: "连接中", replay: false, text: "", ready: false, retry: false });
  const [level, setLevel] = useState(0);
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  const size = Math.min(280, wide ? height * 0.52 : Math.min(width * 0.67, height * 0.34));
  const listening = state.status === "正在听";
  const speaking = ["正在朗读", "正在合成语音", "正在重试语音合成"].includes(state.status);
  const tint = listening ? colors.statusDanger : palette.statusSuccess;
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!listening) return;
    setSeconds(0);
    const timer = setInterval(() => setSeconds(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, [listening]);
  const action = speaking ? (zh ? "停止朗读" : "Stop reading") : listening ? (zh ? "结束并发送" : "Tap to send") : (zh ? "点击说话" : "Tap to speak");
  const status = statusLabel(state.status, zh);
  const idle = state.status === "点击说话";
  const retry = state.retry;
  const caption = idle ? (zh ? "准备就绪" : "Ready") : status;
  const preview = state.text.length > 100 ? state.text.slice(0, 100).replace(/[\uD800-\uDBFF]$/, "").trimEnd() + "…" : state.text;
  useEffect(() => {
    type KeepAwake = { activate(tag: string): Promise<boolean>; deactivate(tag: string): Promise<boolean> };
    const awake = (globalThis as { expo?: { modules?: { ExpoKeepAwake?: KeepAwake } } }).expo?.modules?.ExpoKeepAwake;
    const tag = "paseo-carmode";
    void awake?.activate(tag).catch(() => {});
    const session = drive(rpc, agentId, undefined, (status, replay = false, text = "", ready = false, retry = false) => {
      update({ status, replay, text, ready, retry });
    }, error => {
      if (error) update({ status: error, replay: false, text: "", ready: false, retry: false });
    }, undefined, { level: setLevel, playAudio: (source, signal) => playNative(source.base64, signal) });
    current.current = session;
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") {
        session.stop();
        close();
      }
    });
    return () => {
      subscription.remove();
      session.stop();
      void awake?.deactivate(tag).catch(() => {});
    };
  }, [agentId]);

  const exit = () => { current.current?.stop(); close(); };
  return <Modal visible presentationStyle="fullScreen" onRequestClose={exit} supportedOrientations={["portrait", "landscape"]}>
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <View style={{ flex: 1, paddingHorizontal: 20, paddingVertical: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderColor: withAlpha(colors.foreground, 0.12) }}>
          <Icon name="Car" size={26} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 20, fontWeight: "600" }}>{title || (zh ? "当前会话" : "Current chat")}</Text>
          <Pressable accessibilityRole="button" onPress={exit} style={{ flexDirection: "row", gap: 6, alignItems: "center", paddingHorizontal: 16, height: 48, borderRadius: 24, backgroundColor: colors.surface2 }}>
            <Icon name="X" size={20} color={colors.foreground} />
            <Text style={{ color: colors.foreground, fontSize: 18 }}>{zh ? "退出" : "Exit"}</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1, flexDirection: wide ? "row" : "column", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 16, width: "100%" }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: retry ? colors.statusWarning : tint }} />
              <Text accessibilityLiveRegion="polite" style={{ flexShrink: 1, color: colors.foregroundMuted, fontWeight: "600",
                fontSize: preview ? 19 : 24, textAlign: "center" }}>{caption}</Text>
            </View>
            {listening && <Text style={{ color: colors.foreground, fontVariant: ["tabular-nums"], fontSize: 44, fontWeight: "600" }}>
              0:{String(seconds).padStart(2, "0")}<Text style={{ fontSize: 22, color: colors.foregroundMuted }}> / 0:20</Text>
            </Text>}
            {!!preview && <Text numberOfLines={wide || height < 700 ? 3 : 4} ellipsizeMode="tail"
              style={{ color: colors.foreground, fontSize: wide ? 28 : 30, fontWeight: "600", textAlign: "center", maxWidth: 660 }}>{preview}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={state.ready || listening || speaking ? action : status} disabled={!state.ready && !listening && !speaking} onPress={() => current.current?.press()}
            style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center",
              opacity: pressed ? 0.72 : 1, backgroundColor: withAlpha(tint, 0.1), borderColor: withAlpha(tint, 0.28), borderWidth: 1 })}>
            <View style={{ padding: size * (listening ? 0.04 + level * 0.07 : 0.06), backgroundColor: withAlpha(tint, 0.22), borderRadius: size }}>
              <View style={{ width: size * 0.76, height: size * 0.76, gap: 10, borderRadius: size, backgroundColor: tint, alignItems: "center", justifyContent: "center" }}>
                <Icon name={listening || speaking ? "Square" : state.ready ? "Mic" : "Ellipsis"} color={colors.accentForeground} size={size * 0.29} />
                {(listening || speaking || state.ready) && <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: Math.min(23, size * 0.09), fontWeight: "700", color: colors.accentForeground }}>{action}</Text>}
              </View>
            </View>
          </Pressable>
          <View style={{ flex: wide ? undefined : 0.55, justifyContent: "center" }}>
            <Pressable accessibilityRole="button" disabled={!state.replay} onPress={() => current.current?.repeat()}
              style={{ alignItems: "center", flexDirection: "row", gap: 8, padding: 16, borderRadius: 32, backgroundColor: colors.surface2, opacity: state.replay ? 1 : 0.42 }}>
              <Icon name="RotateCcw" size={24} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 20 }}>{retry ? (zh ? "重试朗读" : "Retry audio") : (zh ? "重播" : "Replay")}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </SafeAreaView>
  </Modal>;
}

function CarPopover({ agentId, close, layout, theme }: PluginComposerPillPopoverProps) {
  const kit = useKit(theme, layout.compact);
  const title = useAgent(agentId, agent => agent.title);
  return <View testID="voice-car-chat" style={{ padding: 16, gap: 12, width: layout.compact ? "100%" : 320 }}>
    <Controls key={agentId} kit={kit} agentId={agentId} title={title || "This chat"} close={close} />
  </View>;
}

function instructions(zh: boolean, language?: string) {
  if (language?.startsWith("zh")) return zh ? "说“你好助手”加上你的问题，或说“重复回答”“退出车载模式”。"
    : "Say “你好助手” before your question, “重复回答” to replay or “退出车载模式” to exit.";
  return zh ? "说“Hey assistant”加上问题，或说“Repeat reply”重播、“Stop car mode”退出。"
    : "Say “Hey assistant” followed by your question, “Repeat reply” or “Stop car mode”.";
}

function Controls({ kit, agentId, title, stt, close }: {
  kit: Kit; agentId: string; title: string; stt?: boolean; close: () => void;
}) {
  const { zh } = useDisplay();
  const colors = kit.theme.colors;
  const [language, setLanguage] = useState<string>();
  const [canRepeat, setRepeat] = useState(false);
  const [status, show] = useState("Starting"), [error, report] = useState("");
  const rpc = useRpc(carRpc), current = useRef<ReturnType<typeof drive> | null>(null);
  useEffect(() => {
    let mounted = true;
    current.current = drive(async input => {
      const reply = await rpc(input);
      if (mounted && input.action === "start") setLanguage(reply.language);
      return reply;
    }, agentId, stt, (text, replay = false) => {
      show(text);
      setRepeat(replay);
    }, message => {
      if (!mounted) return;
      if (message) report(message);
      else close();
    });
    return () => { mounted = false; current.current?.stop(); };
  }, [agentId, stt]);
  if (error) return <>
    <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>{statusLabel(error, zh)}</Text>
    <CarButton kit={kit} label={zh ? "关闭" : "Close"} icon="X" press={close} />
  </>;
  return <>
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 16 }}>
      <Text numberOfLines={1} style={kit.t.meta}>{title}</Text>
      <Icon name={status === "Speaking" ? "Volume2" : "Mic"} size={48} color={colors.foreground} />
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontSize: 28, fontWeight: "700", textAlign: "center" }}>{statusLabel(status, zh)}</Text>
    </View>
    {status === "Speaking" && <CarButton kit={kit} label={zh ? "停止朗读" : "Stop reading"} icon="Square" press={() => current.current?.interrupt()} />}
    <CarButton kit={kit} label={zh ? "退出车载模式" : "Stop car mode"} icon="Square" press={() => current.current?.stop()} />
    {canRepeat && <CarButton kit={kit} label={zh ? "重播" : "Repeat reply"} icon="RotateCcw" press={() => current.current?.repeat()} secondary />}
    {language && <Text style={{ color: colors.foreground, fontSize: 18 }}>{instructions(zh, language)}</Text>}
  </>;
}

function CarButton({ kit, label, icon, press, secondary }: {
  kit: Kit; label: string; icon: string; press: () => void; secondary?: boolean;
}) {
  const colors = kit.theme.colors;
  const color = secondary ? colors.foreground : colors.surface0;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press}
    style={({ pressed }) => ({ minHeight: 80, borderRadius: 16, padding: 12, gap: 12, alignItems: "center",
      justifyContent: "center", flexDirection: "row", opacity: pressed ? 0.7 : 1,
      backgroundColor: secondary ? colors.surface2 : colors.foreground })}>
    <Icon name={icon} size={28} color={color} />
    <Text style={{ color, fontSize: 22, fontWeight: "700", flexShrink: 1 }}>{label}</Text>
  </Pressable>;
}

export function CarMode({ kit, settings, active, setActive }: {
  kit: Kit; settings: Settings; active: string | null; setActive: (id: string | null) => void;
}) {
  const { zh } = useDisplay();
  const { chat } = settings, stt = !!settings.speech?.stt;
  useEffect(() => setActive(null), [chat?.id, chat?.there, stt]);
  return <Group kit={kit} title={zh ? "车载模式" : "Car mode"}><Card kit={kit} testID="voice-car">
    {chat?.there && active === chat.id ? <Controls kit={kit} agentId={chat.id} title={chat.title} stt={stt} close={() => setActive(null)} />
      : native ? <Text style={kit.t.meta}>{carTip(zh)}</Text>
      : !supported(stt) ? <Text style={kit.t.meta}>{zh ? "请使用支持语音识别和朗读的浏览器。" : "Open Paseo in a browser with speech recognition and spoken replies to use car mode."}</Text>
      : !chat?.there ? <Text style={kit.t.meta}>{zh ? "请先在 Who answers 中选择会话。" : "Choose a chat under Who answers first."}</Text>
      : <>
        <Text style={kit.t.meta}>{zh ? "请停车后设置，保持页面在前台。附近的人也可以发出指令。" : "Set up while parked. Keep this page visible. Anyone nearby can speak."} {instructions(zh, settings.speech?.language)}</Text>
        {settings.counts && <Text style={kit.t.meta}>{zh ? "语音消息与手动输入具有相同权限，包括批准操作。" : "Spoken messages count like typed messages, including approvals."}</Text>}
        <Text style={kit.t.meta}>{zh ? (stt ? "检测到的人声会先发给转写服务，再检查唤醒词。" : "浏览器可能在线处理语音。") : stt ? "Paseo sends detected speech to its transcription service, including nearby voices before the wake phrase is checked." : "Your browser may process speech online."} {zh ? (settings.speech?.tts ? "回复会发送到语音合成服务。" : "由浏览器朗读回复。") : settings.speech?.tts ? "Paseo sends replies to its speech service." : "Your browser reads replies aloud."}</Text>
        <CarButton kit={kit} label={zh ? "启动模式" : "Start car mode"} icon="Mic" press={() => setActive(chat.id)} />
      </>}
  </Card></Group>;
}
