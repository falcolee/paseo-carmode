import { useState } from "react";
import { Text, View } from "react-native";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { speechTimeouts, type SpeechTimeouts } from "../shared/contract.ts";
import { Button } from "./kit";
import { useDisplay } from "./language";
import { Card, fieldStyle, row, useKit, type Kit } from "./parts";

const GAP = 24, DEFAULTS = speechTimeouts.parse({});
const textOf = (v: SpeechTimeouts) => `${v.recognition}:${v.synthesis}`;

/** The page holds only what belongs to car mode; recognition and speech themselves are Paseo's. */
export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const kit = useKit(theme, layout.compact);
  const { settings, zh } = useDisplay();
  const saved = settings.status === "ready" ? speechTimeouts.parse(settings.values.timeouts ?? {}) : undefined;
  return <View style={{ gap: GAP, paddingBottom: GAP }}>
    <Language kit={kit} />
    {saved ? <Timeouts key={textOf(saved)} kit={kit} saved={saved} /> : null}
    <Card kit={kit}><Text style={kit.t.meta}>{zh ? "语音识别和朗读使用 Paseo 的语音设置。点会话上方的车载模式进入。" : "Recognition and speech use Paseo's voice settings. Tap Car mode above a chat's message box to open it."}</Text></Card>
  </View>;
}

function Language({ kit }: { kit: Kit }) {
  const { settings, zh } = useDisplay();
  const failed = settings.status === "error" || settings.status === "invalid";
  const ready = settings.status === "ready" ? settings : undefined;
  return <Card kit={kit} testID="car-language">
    <Text style={kit.t.label}>{zh ? "车载界面语言" : "Car mode language"}</Text>
    <View style={row}>
      {(["en", "zh"] as const).map(code => {
        const selected = zh === (code === "zh");
        return <Button key={code} theme={kit.theme} compact={kit.compact} kind={selected ? "primary" : "secondary"}
          icon={selected ? "Check" : undefined} title={code === "zh" ? "中文" : "English"}
          disabled={selected || settings.saving || !ready}
          onPress={() => { if (ready) void settings.save({ ...ready.values, language: code }, ready.revision); }} />;
      })}
    </View>
    {(failed || settings.saveError) && <Button theme={kit.theme} compact={kit.compact} title={zh ? "重新加载语言设置" : "Reload language settings"}
      onPress={() => void (settings.status === "invalid" ? settings.reset() : settings.reload())} />}
  </Card>;
}

function Timeouts({ kit, saved }: { kit: Kit; saved: SpeechTimeouts }) {
  const { settings, zh } = useDisplay();
  const toast = useToast(), [recognition, setRecognition] = useState(String(saved.recognition)), [synthesis, setSynthesis] = useState(String(saved.synthesis));
  const ready = settings.status === "ready" ? settings : undefined;
  const read = (text: string) => /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : NaN;
  const next = { recognition: read(recognition), synthesis: read(synthesis) };
  const valid = speechTimeouts.safeParse(next).success;
  const changed = next.recognition !== saved.recognition || next.synthesis !== saved.synthesis;
  const save = async (timeouts: SpeechTimeouts) => {
    if (!ready) return;
    const ok = await settings.save({ ...ready.values, timeouts }, ready.revision);
    if (ok) toast.show(zh ? "已保存" : "Saved");
  };
  const field = (label: string, value: string, set: (v: string) => void, id: string) => <View style={{ flex: 1, minWidth: 120, gap: 4 }}>
    <Text style={kit.t.meta}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={set} keyboardType="number-pad" maxLength={3} style={fieldStyle(kit)} testID={`car-${id}`} />
  </View>;
  return <Card kit={kit} testID="car-timeouts">
    <Text style={kit.t.label}>{zh ? "网络超时（秒）" : "Network timeouts (seconds)"}</Text>
    <View style={{ flexDirection: "row", gap: 10 }}>
      {field(zh ? "语音识别" : "Recognition", recognition, setRecognition, "recognition")}
      {field(zh ? "每段朗读合成" : "Reading each part", synthesis, setSynthesis, "synthesis")}
    </View>
    <Text style={kit.t.meta}>{zh ? "5 到 300 秒。下次进入车载模式时生效。" : "5 to 300 seconds. They apply the next time car mode opens."}</Text>
    {!valid && <Text accessibilityRole="alert" style={{ ...kit.t.meta, color: kit.theme.colors.statusDanger }}>{zh ? "请输入 5 到 300 的整数。" : "Enter a whole number from 5 to 300."}</Text>}
    {settings.saveError && <Text accessibilityRole="alert" style={{ ...kit.t.meta, color: kit.theme.colors.statusDanger }}>{settings.saveError}</Text>}
    <View style={row}>
      <Button theme={kit.theme} compact={kit.compact} kind="primary" title={zh ? "保存" : "Save"} disabled={!valid || !changed || !ready || settings.saving} onPress={() => void save(next)} testID="car-save" />
      <Button theme={kit.theme} compact={kit.compact} title={zh ? "恢复默认" : "Restore defaults"} disabled={!ready || settings.saving} onPress={() => void save(DEFAULTS)} testID="car-defaults" />
    </View>
  </Card>;
}
