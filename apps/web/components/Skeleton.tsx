"use client";

import type { CSSProperties } from "react";
import { useLang } from "../lib/i18n";
import { LangButton } from "./Header";

const box = (w: string, h: string) => ({ "--w": w, "--h": h }) as CSSProperties;
/** Uneven widths, so the lines look like names and not like a grille. */
const WIDTHS = ["58%", "44%", "66%", "50%", "38%", "61%"];

/** A grey (on signs: pale) shape the size of what is on its way. */
export const Bone = ({ w = "100%", h = "1em" }: { w?: string; h?: string }) => <span className="bone" style={box(w, h)} aria-hidden />;

const Said = () => <span className="sr-only">{useLang().t.loading}</span>;

export function RowBones({ n = 5 }: { n?: number }) {
  return (
    <div className="bones" role="status">
      <Said />
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="row-bone">
          <Bone w={WIDTHS[i % WIDTHS.length]} />
          <Bone w="4.5rem" />
        </div>
      ))}
    </div>
  );
}

export function ChartBones() {
  return (
    <div className="chart-bones" role="status">
      <Said />
      {[30, 22, 26, 45, 70, 88, 100, 92, 80, 84, 60, 42].map((h, i) => (
        <Bone key={i} h={`${h}%`} />
      ))}
    </div>
  );
}

/** The big number on a sign and the line under it. */
export function SignBones() {
  return (
    <div className="sign-bones" role="status">
      <Said />
      <Bone w="70%" h="min(4rem, 15vw)" />
      <Bone w="55%" h="0.9rem" />
    </div>
  );
}

/** A whole page while its code or its data is on the way. */
export function ScreenBones() {
  return (
    <main className="screen" aria-busy>
      <div className="col">
        <div className="board">
          <div className="board-head">
            <Bone w="45%" h="1.1rem" />
            <LangButton />
          </div>
          <SignBones />
        </div>
        <Bone h="44px" />
        <Bone h="44px" />
      </div>
      <div className="stage">
        <ChartBones />
        <RowBones n={6} />
      </div>
    </main>
  );
}

/** The map has no lines to stand in for, so a piece of road runs until it is here. */
export function RoadLoader() {
  return (
    <div className="center-msg road-loader" role="status">
      <Said />
      <span aria-hidden />
    </div>
  );
}
