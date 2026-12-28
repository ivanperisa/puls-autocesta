"use client";

import { ScreenBones } from "./Skeleton";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Activity, useEffect, useLayoutEffect, useRef, useState } from "react";

const code = {
  "/": () => import("./Home").then((m) => m.Home),
  "/statistika/": () => import("./Stats").then((m) => m.Stats),
  "/cestarina/": () => import("./Tolls").then((m) => m.Tolls),
  "/o-podacima/": () => import("./About").then((m) => m.About),
};
type Path = keyof typeof code;
const Home = dynamic(code["/"]);
const PAGES = [
  ["/statistika/", dynamic(code["/statistika/"], { loading: ScreenBones })],
  ["/cestarina/", dynamic(code["/cestarina/"], { loading: ScreenBones })],
  ["/o-podacima/", dynamic(code["/o-podacima/"], { loading: ScreenBones })],
] as const;

/**
 * All screens live in the layout: once opened, a screen stays while others are read, so coming back
 * finds it as it was, with its choices, its place on the page and, for the map, the map itself.
 */
export function Screens() {
  const raw = usePathname() ?? "/";
  const path = raw.endsWith("/") ? raw : `${raw}/`;
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => new Set([path]));
  if (!opened.has(path)) setOpened(new Set([...opened, path]));

  // Where each screen was left. A link that names something starts at the top.
  const left = useRef(new Map<string, number>());
  const shown = useRef(path);
  useEffect(() => {
    const onScroll = () => left.current.set(shown.current, scrollY);
    addEventListener("scroll", onScroll, { passive: true });
    return () => removeEventListener("scroll", onScroll);
  }, []);
  useLayoutEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    scrollTo({ top: location.search ? 0 : (left.current.get(path) ?? 0), behavior: "instant" });
  }, [path]);

  // Later visits open without a connection.
  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  // The other screens' code, once this one is up.
  useEffect(() => {
    const id = setTimeout(() => (Object.keys(code) as Path[]).forEach((p) => void code[p]()), 3000);
    return () => clearTimeout(id);
  }, []);

  return (
    <>
      {/* The map must keep its size and its drawing surface, so it hides itself. */}
      {opened.has("/") && <Home away={path !== "/"} />}
      {PAGES.map(
        ([p, Page]) =>
          opened.has(p) && (
            <Activity key={p} mode={p === path ? "visible" : "hidden"}>
              <Page />
            </Activity>
          ),
      )}
    </>
  );
}
