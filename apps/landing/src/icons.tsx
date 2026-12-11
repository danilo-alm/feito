// Ícones de traço da página, no mesmo desenho de 24 px dos ícones do app.
import type { ReactNode } from "react";

function Icon({ children, width = 1.8 }: { children: ReactNode; width?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const Check = () => <Icon width={2}><path d="M5 12.5l4 4 10-10" /></Icon>;
export const Download = () => <Icon width={2}><path d="M12 4v11" /><path d="M7 10l5 5 5-5" /><path d="M5 20h14" /></Icon>;
export const ArrowDown = () => <Icon width={2}><path d="M12 5v14" /><path d="M6 13l6 6 6-6" /></Icon>;
export const External = () => <Icon width={2}><path d="M7 17L17 7" /><path d="M8 7h9v9" /></Icon>;
export const Chevron = () => <Icon width={2}><path d="M6 9l6 6 6-6" /></Icon>;
export const Copy = () => <Icon width={2}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h9" /></Icon>;
export const Warning = () => <Icon width={2}><path d="M12 3l10 18H2z" /><path d="M12 10v5" /><path d="M12 18h.01" /></Icon>;
export const Info = () => <Icon width={2}><circle cx="12" cy="12" r="9" /><path d="M12 8v5" /><path d="M12 16h.01" /></Icon>;
export const Restart = () => <Icon width={2}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /></Icon>;
export const Lock = () => <Icon><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></Icon>;
export const Monitor = () => <Icon><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></Icon>;
export const Server = () => <Icon><rect x="4" y="3" width="16" height="7" rx="2" /><rect x="4" y="14" width="16" height="7" rx="2" /><path d="M8 6.5h.01M8 17.5h.01" /></Icon>;
export const Devices = () => <Icon><rect x="2" y="5" width="13" height="9" rx="2" /><path d="M5 18h7" /><rect x="17" y="4" width="5" height="16" rx="1.5" /><path d="M15 9.5h2" /></Icon>;
export const Globe = () => <Icon><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Icon>;
export const Sofa = () => <Icon><path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" /><path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v5H3z" /><path d="M6 18v2M18 18v2" /></Icon>;
export const List = () => <Icon><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 12h8M8 15h8" /></Icon>;
export const Moon = () => <Icon><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" /></Icon>;

export const Play = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l12-7z" /></svg>;
export const Pause = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>;
export const PlayRound = () => <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>;

/** O Visto-F de docs/brand, na cor de destaque do tema. */
export const Mark = ({ size }: { size?: number }) => (
  <svg viewBox="0 0 32 32" aria-hidden="true" style={size ? { width: size, height: size } : undefined}>
    <g fill="none" stroke="var(--accent-text)" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4.5 19 L10.5 26.5 L17.5 5.5 H27.5" /><path d="M14.2 15.5 H23" />
    </g>
  </svg>
);
