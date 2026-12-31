import type { PluginClientContext, PluginComposerPillItemProps } from "@getpaseo/plugin/client";
import { CarPill } from "./client/car";
import { contributeChat } from "./client/chat";
import { SettingsScreen } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  const remove = client.addSettingsScreen({ id: "settings", title: "paseo-carmode", icon: "Mic", Component: SettingsScreen }), chat = contributeChat(client);
  const pill = client.addComposerPillItem({ id: "car", title: "Car mode", Component: (props: PluginComposerPillItemProps) => <CarPill {...props} client={client} /> });
  return () => { void pill(); void remove(); chat(); };
}
