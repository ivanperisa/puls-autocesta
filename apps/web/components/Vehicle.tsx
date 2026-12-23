import type { TollClass } from "@puls/shared";

const wheel = (x: number, r = 4) => <circle key={x} cx={x} cy={24} r={r} fill="currentColor" stroke="var(--vehicle-bg, #fff)" strokeWidth="2" />;

/** Side views of what each toll class covers. */
const SHAPES: Record<TollClass, React.ReactNode> = {
  IA: (
    <>
      <path d="M21 21l6-8h9l5 8M27 13l-4-4h-4M36 13l4-3h6" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="18" cy="22" r="5.5" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="44" cy="22" r="5.5" fill="none" stroke="currentColor" strokeWidth="3" />
    </>
  ),
  I: (
    <>
      <path d="M11 24v-6q0-2 2-2.5l7-1.5 6-6q1-1 3-1h9q2 0 3 1l5 6 5 1.5q2 .5 2 2.5v6Z" fill="currentColor" />
      <path d="M24.5 14l4-4H33v4ZM35.5 10H39l3.5 4h-7Z" fill="var(--vehicle-bg, #fff)" />
      {wheel(20)}
      {wheel(44)}
    </>
  ),
  II: (
    <>
      <path d="M9 24V8q0-3 3-3h29q2 0 3 1.5l6 8.5 4 1.5q1.5.5 1.5 2V24Z" fill="currentColor" />
      <path d="M37 9h4l4 6h-8ZM26 9h8v6h-8Z" fill="var(--vehicle-bg, #fff)" />
      {wheel(19)}
      {wheel(45)}
    </>
  ),
  III: (
    <>
      <path d="M5 3h36v21H5ZM43 9h8q1.5 0 2.200 1.300L57 17v7H43Z" fill="currentColor" />
      <path d="M46 12h4.5l2.5 5h-7Z" fill="var(--vehicle-bg, #fff)" />
      {wheel(15)}
      {wheel(49)}
    </>
  ),
  IV: (
    <>
      <path d="M1 2h44v20H1ZM47 7h9q2 0 2.5 2L61 16v8H47Z" fill="currentColor" />
      <path d="M50 10.5h5.5l1.800 6H50Z" fill="var(--vehicle-bg, #fff)" />
      {[8, 17, 38, 53].map((x) => wheel(x))}
    </>
  ),
};

export function Vehicle({ kind }: { kind: TollClass }) {
  return (
    <svg className="vehicle" viewBox="0 0 62 30" width="56" height="27" aria-hidden>
      {SHAPES[kind]}
    </svg>
  );
}
