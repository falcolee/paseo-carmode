import { useEffect, useRef, useState } from "react";
import { AppState, Modal, SafeAreaView, useWindowDimensions, Platform, Pressable, Text, View } from "react-native";
import { useAgent, useRpc, type PluginClientContext, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon } from "@getpaseo/plugin/client/ui";
import { carRpc, type View as Settings } from "../shared/contract.ts";
import { Card, Group, useKit, type Kit } from "./parts";
import { isLight, withAlpha } from "./theme";
import { drive, supported } from "./drive";

const native = Platform.OS === "ios" || Platform.OS === "android";
const nativeTip = "打开会话，点击 Car mode，再点大麦克风说话。再点一次或停顿后自动发送并朗读回复。";
export const carTip = native ? nativeTip : "Open a chat and tap Car mode above the message box.";

type PillProps = PluginComposerPillItemProps & { client: PluginClientContext };

export function CarPill(props: PillProps) {
  const [active, setActive] = useState(false);
  if (active) return <Dashboard key={props.agentId} {...props} close={() => setActive(false)} />;
  return <ComposerPill label="Car mode" icon="Car" onPress={() => native ? setActive(true) : props.openPopover(CarPopover)} />;
}

function Dashboard({ client, agentId, close, theme }: PillProps & { close: () => void }) {
  const palette = theme.colors;
  const colors = isLight(palette) ? {
    ...palette, surface0: palette.foreground, foreground: palette.surface0,
    surface2: withAlpha(palette.surface0, 0.1), foregroundMuted: withAlpha(palette.surface0, 0.72),
  } : palette;
  const title = useAgent(agentId, agent => agent.title);
  const rpc = useRpc(carRpc);
  const current = useRef<ReturnType<typeof drive> | null>(null);
  const [state, update] = useState({ status: "连接中", replay: false, text: "", ready: false });
  const [level, setLevel] = useState(0);
  const { width, height } = useWindowDimensions();
  const wide = width > height;
  const size = Math.min(280, wide ? height * 0.52 : Math.min(width * 0.67, height * 0.34));
  const listening = state.status === "正在听";
  const speaking = state.status === "正在朗读";
  const tint = listening ? colors.statusDanger : colors.accent;
  useEffect(() => {
    type KeepAwake = { activate(tag: string): Promise<boolean>; deactivate(tag: string): Promise<boolean> };
    const awake = (globalThis as { expo?: { modules?: { ExpoKeepAwake?: KeepAwake } } }).expo?.modules?.ExpoKeepAwake;
    const tag = "paseo-carmode";
    void awake?.activate(tag).catch(() => {});
    const session = drive(rpc, agentId, undefined, (status, replay = false, text = "", ready = false) => {
      update({ status, replay, text, ready });
    }, error => {
      if (error) update({ status: error, replay: false, text: "", ready: false });
    }, undefined, { level: setLevel, playAudio: source => client.playAudio(source) });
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
      <View style={{ flex: 1, padding: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <Icon name="Car" size={26} color={colors.foregroundMuted} />
          <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontSize: 20, fontWeight: "600" }}>{title || "当前会话"}</Text>
          <Pressable accessibilityRole="button" onPress={exit} style={{ padding: 14, borderRadius: 28, backgroundColor: colors.surface2 }}>
            <Text style={{ color: colors.foreground, fontSize: 20 }}>退出</Text>
          </Pressable>
        </View>
        <View style={{ flex: 1, flexDirection: wide ? "row" : "column", alignItems: "center", justifyContent: "space-evenly", gap: 12 }}>
          <View style={{ flex: 1, justifyContent: "center", alignItems: "center", gap: 20, width: "100%" }}>
            <Text accessibilityLiveRegion="polite" style={{ color: state.text ? colors.foregroundMuted : colors.foreground,
              fontWeight: "600", fontSize: state.text ? 20 : 32, textAlign: "center" }}>{listening ? "正在听，点击结束并发送" : state.status}</Text>
            {!!state.text && <Text numberOfLines={4} adjustsFontSizeToFit minimumFontScale={0.74}
              style={{ color: colors.foreground, fontSize: 32, fontWeight: "600", textAlign: "center" }}>{state.text}</Text>}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={listening ? "结束并发送" : "点击说话"} disabled={!state.ready && !listening} onPress={() => current.current?.press()}
            style={({ pressed }) => ({ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center",
              opacity: pressed ? 0.72 : 1, backgroundColor: withAlpha(tint, 0.1), borderColor: withAlpha(tint, 0.28), borderWidth: 1 })}>
            <View style={{ padding: size * (listening ? 0.04 + level * 0.07 : 0.06), backgroundColor: withAlpha(tint, 0.22), borderRadius: size }}>
              <View style={{ width: size * 0.74, height: size * 0.74, borderRadius: size, backgroundColor: tint, alignItems: "center", justifyContent: "center" }}>
                <Icon name={listening ? "Square" : speaking ? "Volume2" : state.ready ? "Mic" : "Ellipsis"} color={colors.accentForeground} size={size * 0.37} />
              </View>
            </View>
          </Pressable>
          <View style={{ flex: wide ? undefined : 0.55, justifyContent: "center" }}>
            <Pressable accessibilityRole="button" accessibilityLabel="重播" disabled={!state.replay} onPress={() => current.current?.repeat()}
              style={{ alignItems: "center", flexDirection: "row", gap: 8, padding: 18, borderRadius: 32, backgroundColor: colors.surface2, opacity: state.replay ? 1 : 0.42 }}>
              <Icon name="RotateCcw" size={24} color={colors.foreground} />
              <Text style={{ color: colors.foreground, fontSize: 21 }}>重播</Text>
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

function instructions(language?: string) {
  return language?.startsWith("zh") ? "说“你好助手”加上你的问题，或说“重复回答”“退出车载模式”。"
    : "Say “Hey assistant” followed by your question, “Repeat reply” or “Stop car mode”.";
}

function Controls({ kit, agentId, title, stt, close }: {
  kit: Kit; agentId: string; title: string; stt?: boolean; close: () => void;
}) {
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
    <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>{error}</Text>
    <CarButton kit={kit} label="Close" icon="X" press={close} />
  </>;
  return <>
    <View style={{ alignItems: "center", gap: 10, paddingVertical: 16 }}>
      <Text numberOfLines={1} style={kit.t.meta}>{title}</Text>
      <Icon name={status === "Speaking" ? "Volume2" : "Mic"} size={48} color={colors.foreground} />
      <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontSize: 28, fontWeight: "700", textAlign: "center" }}>{status}</Text>
    </View>
    <CarButton kit={kit} label="Stop car mode" icon="Square" press={() => current.current?.stop()} />
    {canRepeat && <CarButton kit={kit} label="Repeat reply" icon="RotateCcw" press={() => current.current?.repeat()} secondary />}
    {language && <Text style={{ color: colors.foreground, fontSize: 18 }}>{instructions(language)}</Text>}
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
  const { chat } = settings, stt = !!settings.speech?.stt;
  useEffect(() => setActive(null), [chat?.id, chat?.there, stt]);
  return <Group kit={kit} title="Car mode"><Card kit={kit} testID="voice-car">
    {chat?.there && active === chat.id ? <Controls kit={kit} agentId={chat.id} title={chat.title} stt={stt} close={() => setActive(null)} />
      : native ? <Text style={kit.t.meta}>{nativeTip}</Text>
      : !supported(stt) ? <Text style={kit.t.meta}>Open Paseo in a browser with speech recognition and spoken replies to use car mode.</Text>
      : !chat?.there ? <Text style={kit.t.meta}>Choose a chat under Who answers first.</Text>
      : <>
        <Text style={kit.t.meta}>Set up while parked. Keep this page visible. Anyone nearby can speak. {instructions(settings.speech?.language)}</Text>
        {settings.counts && <Text style={kit.t.meta}>Spoken messages count like typed messages, including approvals.</Text>}
        <Text style={kit.t.meta}>{stt ? "Paseo sends detected speech to its transcription service, including nearby voices before the wake phrase is checked." : "Your browser may process speech online."} {settings.speech?.tts ? "Paseo sends replies to its speech service." : "Your browser reads replies aloud."}</Text>
        <CarButton kit={kit} label="Start car mode" icon="Mic" press={() => setActive(chat.id)} />
      </>}
  </Card></Group>;
}
