"use client";

import { useSyncExternalStore } from "react";

export type Theme = "auto" | "light" | "dark";

const subscribe = (f: () => void) => {
  addEventListener("puls-theme", f);
  return () => removeEventListener("puls-theme", f);
};
const saved = (): Theme => {
  const s = localStorage.getItem("theme");
  return s === "dark" || s === "light" ? s : "auto";
};

export const useDark = () => useSyncExternalStore(subscribe, () => document.documentElement.dataset.theme === "dark", () => false);
export const useTheme = () => useSyncExternalStore(subscribe, saved, () => "auto" as Theme);

export function setTheme(t: Theme) {
  if (t === "auto") localStorage.removeItem("theme");
  else localStorage.setItem("theme", t);
  dispatchEvent(new Event("puls-theme-set"));
}
