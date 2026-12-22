/**
 * Public holidays for Croatia and the countries most of its motorway traffic comes from.
 * Dates are local calendar dates ("YYYY-MM-DD"). Only nationwide holidays are listed.
 */
export type Country = "HR" | "SI" | "AT" | "DE" | "HU" | "IT" | "CZ" | "PL";
export const COUNTRIES: readonly Country[] = ["HR", "SI", "AT", "DE", "HU", "IT", "CZ", "PL"];

export type Holiday = { date: string; country: Country; name: string };

/** Western Easter Sunday (anonymous Gregorian algorithm). */
export function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function addDays(date: string, days: number): string {
  const t = Date.parse(`${date}T12:00:00Z`) + days * 86_400_000;
  return new Date(t).toISOString().slice(0, 10);
}

type Rule = [country: Country, name: string, md: string] | [country: Country, name: string, easterOffset: number];

const RULES: Rule[] = [
  ["HR", "Nova godina", "01-01"],
  ["HR", "Sveta tri kralja", "01-06"],
  ["HR", "Uskrs", 0],
  ["HR", "Uskrsni ponedjeljak", 1],
  ["HR", "Praznik rada", "05-01"],
  ["HR", "Dan državnosti", "05-30"],
  ["HR", "Tijelovo", 60],
  ["HR", "Dan antifašističke borbe", "06-22"],
  ["HR", "Dan pobjede i domovinske zahvalnosti", "08-05"],
  ["HR", "Velika Gospa", "08-15"],
  ["HR", "Dan sjećanja na žrtve Domovinskog rata", "11-18"],
  ["HR", "Svi sveti", "11-01"],
  ["HR", "Božić", "12-25"],
  ["HR", "Sveti Stjepan", "12-26"],
  ["SI", "Novo leto", "01-01"],
  ["SI", "Velikonočni ponedeljek", 1],
  ["SI", "Praznik dela", "05-01"],
  ["SI", "Dan državnosti", "06-25"],
  ["SI", "Marijino vnebovzetje", "08-15"],
  ["SI", "Dan reformacije", "10-31"],
  ["SI", "Dan spomina na mrtve", "11-01"],
  ["SI", "Božič", "12-25"],
  ["SI", "Dan samostojnosti", "12-26"],
  ["AT", "Neujahr", "01-01"],
  ["AT", "Ostermontag", 1],
  ["AT", "Staatsfeiertag", "05-01"],
  ["AT", "Christi Himmelfahrt", 39],
  ["AT", "Pfingstmontag", 50],
  ["AT", "Fronleichnam", 60],
  ["AT", "Mariä Himmelfahrt", "08-15"],
  ["AT", "Nationalfeiertag", "10-26"],
  ["AT", "Allerheiligen", "11-01"],
  ["AT", "Mariä Empfängnis", "12-08"],
  ["AT", "Christtag", "12-25"],
  ["AT", "Stefanitag", "12-26"],
  ["DE", "Neujahr", "01-01"],
  ["DE", "Karfreitag", -2],
  ["DE", "Ostermontag", 1],
  ["DE", "Tag der Arbeit", "05-01"],
  ["DE", "Christi Himmelfahrt", 39],
  ["DE", "Pfingstmontag", 50],
  ["DE", "Tag der Deutschen Einheit", "10-03"],
  ["DE", "1. Weihnachtstag", "12-25"],
  ["DE", "2. Weihnachtstag", "12-26"],
  ["HU", "Újév", "01-01"],
  ["HU", "Nemzeti ünnep", "03-15"],
  ["HU", "Nagypéntek", -2],
  ["HU", "Húsvéthétfő", 1],
  ["HU", "A munka ünnepe", "05-01"],
  ["HU", "Pünkösdhétfő", 50],
  ["HU", "Államalapítás ünnepe", "08-20"],
  ["HU", "Nemzeti ünnep", "10-23"],
  ["HU", "Mindenszentek", "11-01"],
  ["HU", "Karácsony", "12-25"],
  ["HU", "Karácsony", "12-26"],
  ["IT", "Capodanno", "01-01"],
  ["IT", "Epifania", "01-06"],
  ["IT", "Lunedì dell'Angelo", 1],
  ["IT", "Festa della Liberazione", "04-25"],
  ["IT", "Festa del Lavoro", "05-01"],
  ["IT", "Festa della Repubblica", "06-02"],
  ["IT", "Ferragosto", "08-15"],
  ["IT", "Ognissanti", "11-01"],
  ["IT", "Immacolata", "12-08"],
  ["IT", "Natale", "12-25"],
  ["IT", "Santo Stefano", "12-26"],
  ["CZ", "Nový rok", "01-01"],
  ["CZ", "Velký pátek", -2],
  ["CZ", "Velikonoční pondělí", 1],
  ["CZ", "Svátek práce", "05-01"],
  ["CZ", "Den vítězství", "05-08"],
  ["CZ", "Cyril a Metoděj", "07-05"],
  ["CZ", "Jan Hus", "07-06"],
  ["CZ", "Den české státnosti", "09-28"],
  ["CZ", "Den vzniku Československa", "10-28"],
  ["CZ", "Den boje za svobodu", "11-17"],
  ["CZ", "Štědrý den", "12-24"],
  ["CZ", "1. svátek vánoční", "12-25"],
  ["CZ", "2. svátek vánoční", "12-26"],
  ["PL", "Nowy Rok", "01-01"],
  ["PL", "Trzech Króli", "01-06"],
  ["PL", "Poniedziałek Wielkanocny", 1],
  ["PL", "Święto Pracy", "05-01"],
  ["PL", "Święto Konstytucji", "05-03"],
  ["PL", "Boże Ciało", 60],
  ["PL", "Wniebowzięcie", "08-15"],
  ["PL", "Wszystkich Świętych", "11-01"],
  ["PL", "Święto Niepodległości", "11-11"],
  ["PL", "Boże Narodzenie", "12-25"],
  ["PL", "Drugi dzień Bożego Narodzenia", "12-26"],
];

const cache = new Map<number, Holiday[]>();

export function holidaysOf(year: number): Holiday[] {
  let list = cache.get(year);
  if (list) return list;
  const e = easter(year);
  list = RULES.map(([country, name, when]) => ({
    country,
    name,
    date: typeof when === "number" ? addDays(e, when) : `${year}-${when}`,
  })).sort((a, b) => a.date.localeCompare(b.date) || a.country.localeCompare(b.country));
  cache.set(year, list);
  return list;
}

export function holidaysOn(date: string): Holiday[] {
  return holidaysOf(Number(date.slice(0, 4))).filter((h) => h.date === date);
}

/** Croatian public holiday: left out of "typical" statistics. */
export function isCroatianHoliday(date: string): boolean {
  return holidaysOn(date).some((h) => h.country === "HR");
}
