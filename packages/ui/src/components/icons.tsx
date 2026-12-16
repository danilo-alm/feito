import { datePickerIconPaths } from "../client/date-picker";
import type { SVGProps } from "react";
import { MARK_PATHS, MARK_SMALL_PATHS, MARK_SMALL_STROKE, MARK_STROKE } from "./brand-mark";

type IconProps = SVGProps<SVGSVGElement> & { label?: string };

function make(paths: React.ReactNode, fill = false) {
  return function Icon({ label, className, ...rest }: IconProps) {
    return (
      <svg
        viewBox="0 0 24 24"
        className={[fill ? "fill" : "", className].filter(Boolean).join(" ") || undefined}
        aria-hidden={label ? undefined : true}
        role={label ? "img" : undefined}
        aria-label={label}
        focusable="false"
        {...rest}
      >
        {paths}
      </svg>
    );
  };
}

export const IconCheck = make(<path d="M6 12.5l4 4 8-9" pathLength="1" />);
export const IconCheckCircle = make(<><circle cx="12" cy="12" r="9" /><path d="M7.5 12.3l3 3 6-6.5" /></>);
export const IconPlus = make(<path d="M12 5v14M5 12h14" />);
export const IconMinus = make(<path d="M5 12h14" />);
export const IconInbox = make(<><path d="M3 13l3-8h12l3 8v6H3z" /><path d="M3 13h5l1 3h6l1-3h5" /></>);
export const IconToday = make(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /><path d="M10 15h4" /></>);
export const IconUpcoming = make(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4M8 14h2M14 14h2M8 17h2" /></>);
export const IconCalendar = make(<><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" /></>);
export const IconSearch = make(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></>);
export const hashIconPath = <path d="M7 20l4-16M13 20l4-16M5 9h16M3 15h16" strokeWidth={1.5} />;
export const IconHash = make(hashIconPath);
export const IconTag = make(<><path d="M3 12V4h8l10 10-8 8z" /><circle cx="7.5" cy="8.5" r="1" /></>);
/** Alvo do prazo: o último dia para concluir a tarefa. */
export const IconDeadline = make(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="0.8" /></>);
export const IconFlag = make(<path d="M5 21V4h11l-2 4 2 4H5" />);
export const IconRepeat = make(<><path d="M17 2l3 3-3 3" /><path d="M4 11V9a4 4 0 0 1 4-4h12" /><path d="M7 22l-3-3 3-3" /><path d="M20 13v2a4 4 0 0 1-4 4H4" /></>);
export const IconPause = make(<path d="M9 5v14m6-14v14" />);
export const IconPlay = make(<path d="m8 5 12 7-12 7z" />);
export const IconSub = make(<><path d="M5 4v7a4 4 0 0 0 4 4h10" /><path d="M15 11l4 4-4 4" /></>);
export const IconFocus = make(<><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r=".8" /></>);
export const IconClock = make(<><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>);
export const IconPanelRight = make(<><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M14.5 4.5v15" /></>);
export const IconChevronDown = make(<path d="M6 9l6 6 6-6" />);
export const IconChevronUp = make(<path d="M6 15l6-6 6 6" />);
export const IconChevronLeft = make(<path d="M15 6l-6 6 6 6" />);
export const IconChevronRight = make(<path d="M9 6l6 6-6 6" />);
export const IconMore = make(<><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></>, true);
export const IconGrip = make(<><circle cx="9" cy="6" r="1.4" /><circle cx="15" cy="6" r="1.4" /><circle cx="9" cy="12" r="1.4" /><circle cx="15" cy="12" r="1.4" /><circle cx="9" cy="18" r="1.4" /><circle cx="15" cy="18" r="1.4" /></>, true);
export const IconList = make(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9h8M8 12h8M8 15h8" /></>);
export const IconBoard = make(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M9.3 4v16M14.7 4v16" /></>);
export const IconTable = make(<><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M4 10h16M4 15h16M10 10v10" /></>);
export const IconSliders = make(<><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></>);
export const IconGear = make(<><path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" /><circle cx="12" cy="12" r="3" /></>);
export const IconBrowse = make(<><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>);
export const IconMenu = make(<path d="M4 7h16M4 12h16M4 17h16" />);
export const IconX = make(<path d="M6 6l12 12M18 6L6 18" />);
export const IconArchive = make(<><rect x="3" y="4" width="18" height="5" rx="1.5" /><path d="M5 9v10h14V9M10 13h4" /></>);
export const IconMove = make(<><path d="M4 12h12M12 7l5 5-5 5" /><path d="M20 5v14" /></>);
export const IconTrash = make(<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" />);
export const IconArrowUp = make(<path d="M12 19V5M6 11l6-6 6 6" />);
/** Linhas de texto: a descrição da tarefa. */
export const IconText = make(<path d="M4 6h16M4 11h16M4 16h10" />);
export const IconArrowDown = make(<path d="M12 5v14M6 13l6 6 6-6" />);
export const IconPromote = make(<><path d="M19 20v-7a4 4 0 0 0-4-4H5" /><path d="M9 13L5 9l4-4" /></>);
export const IconBan = make(<><circle cx="12" cy="12" r="8" /><path d={datePickerIconPaths.clear} /></>);
export const IconAlert = make(<><circle cx="12" cy="12" r="8" /><path d="M12 8v5M12 16v.1" /></>);
export const IconHelp = make(<><circle cx="12" cy="12" r="8.5" /><path d="M9.8 9.5a2.3 2.3 0 0 1 4.4.8c0 1.6-2.2 1.9-2.2 3.2M12 16.6v.1" /></>);
export const IconSun = make(<><circle cx="12" cy="12" r="4" /><path d={datePickerIconPaths.tomorrow} /></>);
export const IconMoon = make(<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />);
export const IconColumnWidth = make(<path d="M4 5v14M20 5v14M8 12h8M10.5 9.5 8 12l2.5 2.5M13.5 9.5 16 12l-2.5 2.5" />);
export const IconMonitor = make(<><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></>);
export const IconKeyboard = make(<><rect x="2.5" y="6" width="19" height="12" rx="2" /><path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8" /></>);
export const IconDownload = make(<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />);
export const IconUpload = make(<path d="M12 20V9M7 13l5-5 5 5M5 4h14" />);
export const IconFileUp = make(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M12 17v-6M9 14l3-3 3 3" /></>);
export const IconPaperclip = make(<path d="M20 11.5l-8.2 8.2a5 5 0 0 1-7.1-7.1l8.6-8.6a3.4 3.4 0 0 1 4.8 4.8l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7" />);
export const IconFile = make(<><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></>);
export const IconZoomIn = make(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M8.5 11h5M11 8.5v5" /></>);
export const IconZoomOut = make(<><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2M8.5 11h5" /></>);
export const IconFitScreen = make(<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" />);
export const IconActualSize = make(<path d="M5.5 8.5 8 7v10M16 8.5 18.5 7v10M12.5 10v.01M12.5 14v.01" />);
export const IconImage = make(<><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="M4 17l5-4 3 2.5 4-4 5 4.5" /></>);
export const IconCamera = make(<><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.5" /></>);
export const IconMic = make(<><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></>);
export const IconMicOff = make(<path d="M9 9v2a3 3 0 0 0 5 2.2M15 10V6a3 3 0 0 0-5.6-1.5M5 11a7 7 0 0 0 11.5 5.4M19 11a7 7 0 0 1-.6 2.8M12 18v3M4 4l16 16" />);
export const IconLock = make(<><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>);
export const IconEdit = make(<path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />);
export const IconInsertAbove = make(<><path d="M8 20V6M4 10l4-4 4 4" /><path d="M17 15v6M14 18h6" /></>);
export const IconInsertBelow = make(<><path d="M8 4v14M4 14l4 4 4-4" /><path d="M17 3v6M14 6h6" /></>);
export const IconSofa = make(<><path d={datePickerIconPaths.weekend} /></>);
export const IconNextWeek = make(<><rect x="4" y="4" width="16" height="16" rx="2" /><path d={datePickerIconPaths.nextWeek} /></>);
export const IconClipboardCopy = make(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
export const IconCopy = make(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /><path d="M14 11v6M11 14h6" /></>);

/** Calendário com o número do dia (o "Hoje" do menu de datas). */
export function IconCalendarDay({ day, className, ...rest }: SVGProps<SVGSVGElement> & { day: number }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" focusable="false" {...rest}>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d={datePickerIconPaths.today} />
      <text x="12" y="17.6" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="currentColor" stroke="none">{day}</text>
    </svg>
  );
}
export const IconShare = make(<><path d="M12 3v12" /><path d="M7.5 7.5L12 3l4.5 4.5" /><path d="M5 12v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></>);
export const IconGlobe = make(<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></>);
export const IconDuplicate = make(<><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>);
export const IconCoffee = make(<><path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z" /><path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 3.5c0 1 1 1.5 1 2.5M12 3.5c0 1 1 1.5 1 2.5" /></>);
export const IconExternal = make(<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />);
export const IconEye = make(<><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>);
export const IconRefresh = make(<path d="M19.5 11A7.5 7.5 0 0 0 6 6.6L4 8.5M4 4v4.5h4.5M4.5 13A7.5 7.5 0 0 0 18 17.4l2-1.9M20 20v-4.5h-4.5" />);
export const IconKey = make(<><circle cx="8" cy="15" r="4" /><path d="M11 12l9-9M17 6l3 3M15 8l2 2" /></>);
export const IconLink = make(<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1" />);
export const IconHeading = make(<path d="M5 5v14M17 5v14M5 12h12" />);
export const IconBold = make(<path d="M6 4h7a4 4 0 0 1 0 8H6V4zm0 8h8a4 4 0 0 1 0 8H6v-8z" />);
export const IconItalic = make(<path d="M10 4h9M5 20h9M15 4 9 20" />);
export const IconStrike = make(<path d="M18 6c-1-2-3-2-5-2-6 0-7 6-2 8M6 18c1 2 3 2 5 2 6 0 7-6 2-8M3 12h18" />);
export const IconBulletList = make(<><path d="M9 6h12M9 12h12M9 18h12" /><circle cx="4" cy="6" r=".6" /><circle cx="4" cy="12" r=".6" /><circle cx="4" cy="18" r=".6" /></>);
export const IconNumberList = make(<path d="M10 6h11M10 12h11M10 18h11M3 4h1v5M3 9h3M2 15c0-3 4-3 4-1 0 1-4 4-4 5h4" />);
export const IconTaskList = make(<><rect x="3" y="4" width="5" height="5" rx="1" /><path d="m3.8 16.5 1.4 1.4 2.6-2.8M11 6.5h10M11 16.5h10" /></>);
export const IconQuote = make(<><path d="M4 6h6v7H4zM14 6h6v7h-6zM10 13c0 4-2 5-4 5M20 13c0 4-2 5-4 5" /></>);
export const IconCode = make(<path d="m7 7-5 5 5 5M17 7l5 5-5 5M14 4l-4 16" />);
export const IconLogout = make(<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />);
export const IconUser = make(<><circle cx="12" cy="8" r="4" /><path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5" /></>);
export const IconChevronsUpDown = make(<path d="M8 9l4-4 4 4M8 15l4 4 4-4" />);
export const IconMail = make(<><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>);

// Símbolo Visto-F. Abaixo de 24 px usa o desenho próprio para tamanhos pequenos.
export function Logo({ size = 24 }: { size?: number }) {
  const small = size < 24;
  const paths = small ? MARK_SMALL_PATHS : MARK_PATHS;
  return (
    <svg
      className="logo"
      viewBox="0 0 32 32"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={small ? MARK_SMALL_STROKE : MARK_STROKE}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths.map((d) => <path key={d} d={d} />)}
    </svg>
  );
}

/** Ícone do vencimento conforme o tom (mesmos ícones do menu de datas). */
export function DueIcon({ tone, day, className }: {
  tone: "late" | "today" | "tomorrow" | "weekend" | "later" | "past"; day: number; className?: string;
}) {
  if (tone === "today") return <IconCalendarDay day={day} className={className} />;
  if (tone === "tomorrow") return <IconSun className={className} />;
  if (tone === "weekend") return <IconSofa className={className} />;
  if (tone === "later") return <IconNextWeek className={className} />;
  return <IconCalendar className={className} />;
}
