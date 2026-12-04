// Cores e ícones que o usuário pode escolher para um projeto. Os valores visuais ficam em @feito/ui:
// client/project-icon-paths.ts (ícones) e globals.css (--proj-<cor>, clara e escura).
import { PROJECT_ICONS } from "./project-icons";

export { PROJECT_ICONS };
export const PROJECT_COLORS = [
  "cereja", "vermelho", "coral", "salmao", "laranja", "terracota", "ambar", "amarelo",
  "oliva", "limao", "verde", "floresta", "menta", "turquesa", "petroleo", "ceu",
  "azul", "marinho", "indigo", "uva", "violeta", "lavanda", "magenta", "rosa",
  "marrom", "taupe", "grafite", "cinza",
] as const;

export type ProjectColor = typeof PROJECT_COLORS[number];
export type ProjectIcon = typeof PROJECT_ICONS[number];
