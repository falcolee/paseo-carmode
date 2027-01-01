import { useState } from "react";
import { Text, View } from "react-native";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { recordingSeconds, speechTimeouts, type SpeechTimeouts } from "../shared/contract.ts";
import { Button } from "./kit";
import { useDisplay } from "./language";
import { Card, fieldStyle, row, useKit, type Kit } from "./parts";

const GAP = 24, DEFAULTS = speechTimeouts.parse({}), RECORD_DEFAULT = recordingSeconds.parse(undefined);
const textOf = (v: SpeechTimeouts, recordSeconds: number) => `${v.recognition}:${v.synthesis}:${recordSeconds}`;

/** The page holds only what belongs to car mode; recognition and speech themselves are Paseo's. */
export function SettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const kit = useKit(theme, layout.compact);
  const { settings, zh } = useDisplay();
  const saved = settings.status === "ready" ? [speechTimeouts.parse(settings.values.timeouts ?? {}), settings.values.recordSeconds] as const : undefined;
  return <View style={{ gap: GAP, paddingBottom: GAP }}>
    <Language kit={kit} />
    {saved ? <Timeouts key={textOf(saved[0], saved[1])} kit={kit} saved={saved[0]} savedRecord={saved[1]} /> : null}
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
    {(failed || settings.saveError) && <Button theme={kit.theme} compact={kit.compact}
      title={settings.status === "invalid" ? (zh ? "重置车载模式设置" : "Reset car mode settings") : (zh ? "重新加载设置" : "Reload settings")}
      onPress={() => void (settings.status === "invalid" ? settings.reset() : settings.reload())} />}
  </Card>;
}

function Timeouts({ kit, saved, savedRecord }: { kit: Kit; saved: SpeechTimeouts; savedRecord: number }) {
  const { settings, zh } = useDisplay();
  const toast = useToast(), [recognition, setRecognition] = useState(String(saved.recognition)), [synthesis, setSynthesis] = useState(String(saved.synthesis)), [record, setRecord] = useState(String(savedRecord));
  const ready = settings.status === "ready" ? settings : undefined;
  const read = (text: string) => /^\d{1,3}$/.test(text.trim()) ? Number(text.trim()) : NaN;
  const next = { recognition: read(recognition), synthesis: read(synthesis) };
  const nextRecord = read(record);
  const timeoutsOk = speechTimeouts.safeParse(next).success, recordOk = recordingSeconds.safeParse(nextRecord).success;
  const valid = timeoutsOk && recordOk;
  const changed = next.recognition !== saved.recognition || next.synthesis !== saved.synthesis || nextRecord !== savedRecord;
  const save = async (timeouts: SpeechTimeouts, recordSeconds: number) => {
    if (!ready) return;
    const ok = await settings.save({ ...ready.values, timeouts, recordSeconds }, ready.revision);
    if (ok) toast.show(zh ? "已保存" : "Saved");
  };
  const field = (label: string, value: string, set: (v: string) => void, id: string) => <View style={{ flex: 1, minWidth: 120, gap: 4 }}>
    <Text style={kit.t.meta}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={set} keyboardType="number-pad" maxLength={3} style={fieldStyle(kit)} testID={`car-${id}`} />
  </View>;
  return <Card kit={kit} testID="car-timeouts">
    <Text style={kit.t.label}>{zh ? "语音服务超时（秒）" : "Speech service timeouts (seconds)"}</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
      {field(zh ? "语音识别" : "Recognition", recognition, setRecognition, "recognition")}
      {field(zh ? "每段语音合成" : "Synthesis per part", synthesis, setSynthesis, "synthesis")}
    </View>
    <View style={row}>
      {field(zh ? "最长录音（秒）" : "Recording limit (seconds)", record, setRecord, "record")}
    </View>
    <Text style={kit.t.meta}>{zh ? "录音 5 到 120 秒，其他两项 5 到 300 秒。下次进入车载模式时生效。" : "Recording 5 to 120 seconds, the other two 5 to 300 seconds. They apply the next time car mode opens."}</Text>
    {!timeoutsOk && <Text accessibilityRole="alert" style={{ ...kit.t.meta, color: kit.theme.colors.statusDanger }}>{zh ? "识别和合成请输入 5 到 300 的整数。" : "Enter a whole number from 5 to 300 for recognition and reading."}</Text>}
    {!recordOk && <Text accessibilityRole="alert" style={{ ...kit.t.meta, color: kit.theme.colors.statusDanger }}>{zh ? "录音请输入 5 到 120 的整数。" : "Enter a whole number from 5 to 120 for recording."}</Text>}
    {settings.saveError && <Text accessibilityRole="alert" style={{ ...kit.t.meta, color: kit.theme.colors.statusDanger }}>{settings.saveError}</Text>}
    <View style={row}>
      <Button theme={kit.theme} compact={kit.compact} kind="primary" title={zh ? "保存" : "Save"} disabled={!valid || !changed || !ready || settings.saving} onPress={() => void save(next, nextRecord)} testID="car-save" />
      <Button theme={kit.theme} compact={kit.compact} title={zh ? "恢复默认" : "Restore defaults"} disabled={!ready || settings.saving} onPress={() => void save(DEFAULTS, RECORD_DEFAULT)} testID="car-defaults" />
    </View>
  </Card>;
}
