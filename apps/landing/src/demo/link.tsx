import type { ComponentProps } from "react";
import { router } from "./navigation";

export default function Link({ href, onClick, ...props }: ComponentProps<"a"> & { href: string }) {
  if (!href.startsWith("/") || href.startsWith("//")) return <a {...props} href={href} target="_blank" rel="noreferrer" onClick={onClick} />;
  return (
    <a {...props} href={href} onClick={(event) => {
      onClick?.(event);
      if (!event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        router.push(href);
      }
    }} />
  );
}
