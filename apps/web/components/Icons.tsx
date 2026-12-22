/** One-colour line icons, 24 px grid. */
const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const PATHS = {
  map: "M9 4 3.5 6.5v13L9 17l6 3 5.5-2.5v-13L15 7 9 4Zm0 0v13m6-10v13",
  stats: "M4 20h16M7 16v-5m5 5V5m5 11V9",
  toll: "M17.5 7.2A6.5 6.5 0 1 0 17.5 16.8M4 10.5h9M4 13.5h8",
  about: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5m0-8.2v.1",
  search: "M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13Zm4.8-1.7L20 20",
  back: "M14.5 5.5 8 12l6.5 6.5",
  close: "m6.5 6.5 11 11m0-11-11 11",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  pause: "M8.5 6v12m7-12v12",
} as const;

export function Icon({ name, size = 22 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" {...P}>
      <path d={PATHS[name]} />
    </svg>
  );
}
