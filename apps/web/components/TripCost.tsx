"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { TOLL_CLASSES, type TollFile } from "@puls/shared";
import type { Segment } from "../lib/data";
import { eur } from "../lib/format";
import { useLang } from "../lib/i18n";
import { encOff, setPrefs, USUAL_LITRES, usePrefs, type Enc } from "../lib/prefs";
import { discounted, tripToll } from "../lib/route";
import { Choice } from "./Board";
import { Vehicle } from "./Vehicle";

/** Toll and fuel for the trip in the person's own vehicle; what is set here stays for the next trip. */
export function TripCost({ legs, km, file }: { legs: Segment[]; km: number; file: TollFile }) {
  const { t, lang } = useLang();
  const p = usePrefs();
  const toll = tripToll(legs, file, TOLL_CLASSES.indexOf(p.cls));
  const paid = toll.parts;
  const off = encOff(p.enc, new Date().getMonth() + 1);
  const less = discounted(paid, off);
  const litres = p.litres ?? USUAL_LITRES[p.cls];
  const ways = p.back ? 2 : 1;
  const fuel = (km / 100) * litres * p.fuel * ways;
  const total = (toll.eur - less) * ways + fuel;
  return (
    <section className="cost">
      <h3>{t.cost}</h3>
      <p className="cost-total">
        <strong>
          {toll.state === "least" && `${t.tollLeast} `}
          {eur(total, lang)}
        </strong>
        {p.people > 1 && <span>{t.perPerson(eur(total / p.people, lang))}</span>}
      </p>
      <dl className="facts">
        {(paid.length > 1 ? paid : []).map((x) => (
          <div key={`${x.from}${x.to}`} className="cost-part">
            <dt>{x.from === x.to ? x.from : `${x.from} – ${x.to}`}</dt>
            <dd>{eur(x.eur, lang)}</dd>
          </div>
        ))}
        <div>
          <dt>{p.back ? t.tollBoth : t.routeToll}</dt>
          <dd>{toll.state === "unknown" ? t.tollUnknown : eur(toll.eur * ways, lang)}</dd>
        </div>
        {less > 0 && (
          <div>
            <dt>{t.encOff(`${(off * 100).toLocaleString(lang === "en" ? "en-GB" : "hr-HR")} %`)}</dt>
            <dd>−{eur(less * ways, lang)}</dd>
          </div>
        )}
        <div>
          <dt>{t.fuel}</dt>
          <dd>{eur(fuel, lang)}</dd>
        </div>
      </dl>

      <fieldset className="tiles-row vehicles">
        <legend className="sr-only">{t.tollClass}</legend>
        {TOLL_CLASSES.map((c) => (
          <label key={c} title={t.tollClasses[c]}>
            <input type="radio" name="trip-class" checked={c === p.cls} onChange={() => setPrefs({ cls: c, litres: null })} />
            <Vehicle kind={c} />
            <span className="small">{c}</span>
          </label>
        ))}
      </fieldset>
      <p className="muted small vehicle-name">
        {p.cls}: {t.tollClasses[p.cls]}
      </p>
      <Choice label="ENC" name="enc" options={(["none", "enc", "season"] as Enc[]).map((e) => [e, t.enc[e]!] as const)} value={p.enc} onChange={(enc) => setPrefs({ enc })} />
      <div className="cost-set">
        <NumberField label={t.litres} value={litres} max={99} onChange={(v) => setPrefs({ litres: v })} />
        <NumberField label={t.fuelPrice} value={p.fuel} max={9} onChange={(v) => setPrefs({ fuel: v })} />
        <label>
          <span className="small muted">{t.people}</span>
          <select value={p.people} onChange={(e) => setPrefs({ people: Number(e.target.value) })}>
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="cost-back">
        <input type="checkbox" checked={p.back} onChange={(e) => setPrefs({ back: e.target.checked })} />
        {t.thereAndBack}
      </label>
      <p className="muted small">
        {t.costNote}
        {less > 0 && ` ${t.encNote}`}
        {toll.state === "least" && ` ${t.tollLeastNote}`}
      </p>
      {paid.length === 1 && paid[0]!.from !== paid[0]!.to && (
        <Link prefetch={false} className="link" href={`/cestarina/?od=${encodeURIComponent(paid[0]!.from)}&do=${encodeURIComponent(paid[0]!.to)}${lang === "en" ? "&lang=en" : ""}`}>
          {t.tollOther}
        </Link>
      )}
    </section>
  );
}

/** Accepts a comma or a point and keeps what is typed until it makes sense. */
function NumberField({ label, value, max, onChange }: { label: string; value: number; max: number; onChange: (v: number) => void }) {
  const { lang } = useLang();
  const shown = value.toLocaleString(lang === "en" ? "en-GB" : "hr-HR", { maximumFractionDigits: 3 });
  const [text, setText] = useState(shown);
  const [typing, setTyping] = useState(false);
  useEffect(() => void (typing || setText(shown)), [shown, typing]);
  return (
    <label>
      <span className="small muted">{label}</span>
      <input
        inputMode="decimal"
        value={text}
        onFocus={(e) => (setTyping(true), e.currentTarget.select())}
        onBlur={() => setTyping(false)}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value.replace(",", "."));
          if (e.target.value.trim() !== "" && v >= 0 && v <= max) onChange(v);
        }}
      />
    </label>
  );
}
