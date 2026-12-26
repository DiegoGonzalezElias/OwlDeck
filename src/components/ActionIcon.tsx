import {
  AppWindow,
  Clapperboard,
  CornerUpLeft,
  Files,
  House,
  Keyboard,
  Layers,
  MicOff,
  Play,
  Puzzle,
  Timer,
  Type,
  Volume2,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import type { Action } from "../config";

const ICONS: Record<Action["type"], LucideIcon> = {
  hotkey: Keyboard,
  media: Play,
  text: Type,
  open: AppWindow,
  volume: Volume2,
  delay: Timer,
  page: Files,
  back: CornerUpLeft,
  profile: Layers,
  toggleMicrophone: MicOff,
  obs: Clapperboard,
  homeAssistant: House,
  http: Webhook,
  plugin: Puzzle,
};

export function ActionIcon({ type, size = 18 }: { type: Action["type"]; size?: number }) {
  const Icon = ICONS[type];
  return <Icon size={size} aria-hidden />;
}
