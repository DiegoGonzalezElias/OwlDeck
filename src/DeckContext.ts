import { createContext, useContext } from "react";
import type { InstalledPlugins, ObsState } from "./api";
import type { CustomGesture, Profile } from "./config";

/** Lo que necesitan los editores de acciones para ofrecer opciones. */
export interface Deck {
  profiles: Profile[];
  /** Perfil que se está editando. */
  profile: Profile;
  obs: ObsState;
  plugins: InstalledPlugins;
  customGestures: CustomGesture[];
}

export const DeckContext = createContext<Deck | null>(null);

export function useDeck(): Deck {
  const deck = useContext(DeckContext);
  if (!deck) throw new Error("Falta DeckContext");
  return deck;
}
