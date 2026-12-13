"use client";
import { useGreeting } from "../client/greeting";
import { useApp } from "./app";
import { useT } from "./language";

/** Saudação do Hoje na cara aconchegante, pela hora no fuso da conta. */
export function TodayGreeting() {
  const app = useApp();
  return <p className="greet">{useGreeting(app.timezone, app.me.preferences, useT())}</p>;
}
