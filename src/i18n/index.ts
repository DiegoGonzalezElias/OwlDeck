import { es } from "./es";

/** Todos los idiomas deben tener las mismas claves que el español. */
export type Messages = typeof es;

/** Idioma activo. Para añadir otro: crear su archivo con el tipo Messages y elegirlo aquí. */
export const t: Messages = es;
