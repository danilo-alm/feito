import type { Metadata } from "next";
import { BrowserApp } from "@/components/browser-app";

export const metadata: Metadata = { title: "Invitation", robots: { index: false }, referrer: "no-referrer" };

export default function InvitePage() {
  return <BrowserApp />;
}
