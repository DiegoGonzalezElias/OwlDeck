import { en } from "./en";
import { es } from "./es";

/** Todos los idiomas deben tener las mismas claves que el español. */
export type Messages = typeof es;

/** Para añadir otro: crear su archivo con el tipo Messages, y sus textos en `language.rs`. */
const LANGUAGES = { es, en };
export type Language = keyof typeof LANGUAGES;

/**
 * Textos en el idioma activo. Cambia con `setLanguage`: hay que leerlo al dibujar, no guardarlo en
 * constantes del módulo.
 */
export let t: Messages = navigator.language.startsWith("es") ? es : en;

export function setLanguage(language: Language) {
  t = LANGUAGES[language];
  document.documentElement.lang = language;
}
