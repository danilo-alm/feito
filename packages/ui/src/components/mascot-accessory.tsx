"use client";
import { useAmbience } from "../client/ambience";
import { seasonalAccessory } from "../client/seasonal";
import { useApp } from "./app";

export function useMascotAccessory() {
  const { seasonalAccessories } = useAmbience();
  const { reference } = useApp();
  return seasonalAccessories ? seasonalAccessory(reference) : null;
}
