import { useEffect, useRef, useState } from "react";
import { AppState, Platform, Pressable, Text, View } from "react-native";
import { useAgent, useComposers, useRpc, type PluginClientContext, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon, ScrollView } from "@getpaseo/plugin/client/ui";
import { carRpc, type View as Settings } from "../shared/contract.ts";
import { Card, Group, useKit, type Kit } from "./parts";
import { drive, supported } from "./drive";

const native = Platform.OS === "ios" || Platform.OS === "android";
const nativeTip = "Use Paseo’s mic to dictate into the message box, then tap Car mode before sending. For hands-free listening, open Paseo over HTTPS in your browser.";
export const carTip = native ? nativeTip : "Open a chat and tap Car mode above the message box.";

export function CarPill({ openPopover, client }: PluginComposerPillItemProps & { client: PluginClientContext }) {
  return <ComposerPill label="Car mode" icon="Car" onPress={() => openPopover(native
    ? (props: PluginComposerPillPopoverProps) => <DraftPanel key={props.agentId} {...props} client={client} />
    : CarPopover)} />;
}

// Native Paseo exposes its composer and audio playback to plugins, but owns the microphone.
function DraftPanel({ client, agentId, close, layout, theme }: PluginComposerPillPopoverProps & { client: PluginClientContext }) {
  const kit = useKit(theme, layout.compact);
  const [composer] = useComposers({ agentId });
  const words = composer?.prompt.trim() ?? "";
  const rpc = useRpc(carRpc);
  const current = useRef<ReturnType<typeof drive> | null>(null);
  const [status, show] = useState("");
  const [canRepeat, setRepeat] = useState(false);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") { current.current?.stop(); close(); }
    });
    return () => { subscription.remove(); current.current?.stop(); };
  }, []);

  function send() {
    if (current.current || !words || words.length > 2000) return;
    show("Starting");
    current.current = drive(rpc, agentId, undefined, (text, replay = false) => {
      show(text);
      setRepeat(replay);
    }, error => { if (error) show(error); }, undefined, {
      words, playAudio: source => client.playAudio(source),
    });
  }
  return <View style={{ padding: 16, gap: 12 }}>
    {status ? <Text accessibilityLiveRegion="polite" style={kit.t.title}>{status}</Text>
      : !words ? <Text style={kit.t.body}>{nativeTip}</Text>
      : words.length > 2000 ? <Text style={kit.t.body}>Shorten your draft to 2,000 characters or less.</Text>
      : <>
        <Text style={kit.t.meta}>Send this text as a voice message to this chat. The draft stays in the message box.</Text>
        <ScrollView style={{ maxHeight: 150 }}><Text style={kit.t.title}>{words}</Text></ScrollView>
        <CarButton kit={kit} label="Send and read reply" icon="ArrowUp" press={send} />
      </>}
    {canRepeat && <CarButton kit={kit} label="Repeat reply" icon="RotateCcw" press={() => current.current?.repeat()} />}
    <CarButton kit={kit} label="Close" icon="X" press={() => { current.current?.stop(); close(); }} secondary />
  </View>;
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
