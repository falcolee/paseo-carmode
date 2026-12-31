import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useAgent, useRpc, type PluginComposerPillItemProps, type PluginComposerPillPopoverProps } from "@getpaseo/plugin/client";
import { ComposerPill, Icon } from "@getpaseo/plugin/client/ui";
import { carRpc, type View as Settings } from "../shared/contract.ts";
import { Card, Group, useKit, type Kit } from "./parts";
import { drive, supported } from "./drive";

export function CarPill({ openPopover }: PluginComposerPillItemProps) {
  return <ComposerPill label="Car mode" icon="Car" onPress={() => openPopover(CarPopover)} />;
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
