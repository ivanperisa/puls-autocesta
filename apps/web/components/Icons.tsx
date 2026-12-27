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
  expand: "M14 4h6v6m0-6-7 7M10 20H4v-6m0 6 7-7",
  shrink: "M20 10h-6V4m0 6 6.500-6.500M4 14h6v6m0-6-6.500 6.500",
  play: "M8 5.5v13l10.5-6.5L8 5.5Z",
  pause: "M8.5 6v12m7-12v12",
  route: "M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7",
  locate: "M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12Zm0-15v3m0 12v3M3 12h3m12 0h3",
  swap: "M8 20V5m0 0L4 9m4-4 4 4m4-5v15m0 0 4-4m-4 4-4-4",
  warning: "M12 4 3 19.5h18L12 4Zm0 6v4.5m0 2.4v.1",
  thermometer: "M12 14.5V5a2 2 0 1 0-4 0v9.5a4 4 0 1 0 4 0ZM15.5 6h3m-3 3.5h3",
  road: "M8 4 4 20M16 4l4 16M12 5v2.5m0 3V14m0 3v3",
  drop: "M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0c0-4.3 6-10.5 6-10.5Z",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-13v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4",
  moon: "M20 14.2A8.300 8.300 0 0 1 9.800 4a8.300 8.300 0 1 0 10.200 10.200Z",
  cloud: "M7 18.5a4 4 0 0 1-.500-7.97 5.5 5.5 0 0 1 10.7 1A3.5 3.5 0 0 1 17 18.5H7Z",
  rain: "M7 14.5a4 4 0 0 1-.500-7.97 5.5 5.5 0 0 1 10.7 1A3.5 3.5 0 0 1 17 14.5M8.5 14 7 18m5.5-4L11 18m5.5-4L15 18",
  wind: "M3 9h11a2.5 2.5 0 1 0-2.4-3.2M3 13h15a2.5 2.5 0 1 1-2.4 3.2M3 17h7",
  arrowUp: "M12 20V4m0 0-5.5 5.5M12 4l5.5 5.5",
  eye: "M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Zm9.5 2.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6Z",
  star: "m12 3.8 2.5 5.200 5.700.8-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.8L12 3.800Z",
  share: "M12 15V3.500m0 0L8 7.500m4-4 4 4M7 11H5.500v9.500h13V11H17",
  check: "m5 12.500 4.500 4.500L19 7.500",
  bolt: "M13 3 5.5 13.5H12L11 21l7.5-10.5H12L13 3Z",
} as const;

export function Icon({ name, size = 22 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden focusable="false" {...P}>
      <path d={PATHS[name]} />
    </svg>
  );
}
