import type { ReactNode } from "react";
import { View } from "react-native";
import { SettingsCard } from "@getpaseo/plugin/client/ui";
import { text, type Theme } from "./kit";

/** What every part of the page is drawn with. */
export type Kit = { theme: Theme; compact: boolean; t: ReturnType<typeof text> };
export function useKit(theme: Theme, compact: boolean): Kit {
  return { theme, compact, t: text(theme.colors) };
}
/** One box of the page. The frame is Paseo's: with a second host Paseo draws the page inside that host's card, takes the frames in it
 * away and pulls them 16 px outward. A plugin can't ask whether that is so, but 16 px inside Paseo's own card are right in both cases. */
export function Card({ children, testID }: { kit: Kit; children: ReactNode; testID?: string }) {
  return <SettingsCard testID={testID}><View style={{ paddingHorizontal: 16, paddingVertical: 14, gap: 12 }}>{children}</View></SettingsCard>;
}
export const fieldStyle = ({ theme: { colors: c }, compact }: Kit) => ({ minWidth: 0, minHeight: compact ? 44 : 32, paddingHorizontal: 10, borderRadius: 6, borderWidth: 1, borderColor: c.border, color: c.foreground, fontSize: compact ? 15 : 13, backgroundColor: c.surface0 }) as const;
export const row = { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 } as const;
