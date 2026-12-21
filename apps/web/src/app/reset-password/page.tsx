import type { Metadata } from "next";
import { BrowserApp } from "@/components/browser-app";

export const metadata: Metadata = { title: "New password", robots: { index: false }, referrer: "no-referrer" };

export default function ResetPasswordPage() {
  return <BrowserApp />;
}
