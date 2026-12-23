/**
 * HAC's own toll revenue, EUR without VAT, copied by hand once a year from hac.hr:
 * "Izvještaj o naplaćenim cestarinama" (2024, 2025) and "Izvještaj o poslovanju" (2018–2023).
 */
const HRK = 7.5345;

export const YEARS: { year: number; eur: number; note?: "arz" | "covid" | "price" }[] = [
  { year: 2025, eur: 469_080_799.72 },
  { year: 2024, eur: 429_508_628.31, note: "price" },
  { year: 2023, eur: 380_969_468 },
  { year: 2022, eur: 349_301_681 },
  { year: 2021, eur: 2_284_383_020 / HRK, note: "arz" },
  { year: 2020, eur: 1_333_058_597 / HRK, note: "covid" },
  { year: 2019, eur: 1_993_302_980 / HRK },
  { year: 2018, eur: 1_891_857_880 / HRK },
];

/** January to December. */
export const MONTHS: Record<number, number[]> = {
  2024: [21_998_860.06, 22_277_680.48, 25_752_592.87, 29_666_435.71, 34_361_551.51, 39_346_652.18, 60_694_289.08, 65_352_786.21, 41_124_269.06, 33_961_768.23, 27_899_791.34, 27_071_951.58],
  2025: [25_348_966.61, 23_639_846.62, 27_406_018.69, 35_388_187.14, 37_047_587.83, 46_218_490.64, 62_078_648.29, 67_933_060.08, 45_420_715.51, 35_897_081.58, 29_342_337.31, 33_359_859.42],
};

/** HAC keeps Zagreb – Bosiljevo 2 (A1) together with the A6. */
export const ROADS_2025: { roads: string[]; from: string; to: string; eur: number }[] = [
  { roads: ["A3"], from: "Bregana", to: "Lipovac", eur: 146_795_012.89 },
  { roads: ["A1", "A6"], from: "Zagreb", to: "Rijeka", eur: 140_740_191.13 },
  { roads: ["A1"], from: "Bosiljevo 2", to: "Ploče", eur: 133_192_697.44 },
  { roads: ["A4"], from: "Goričan", to: "Zagreb", eur: 27_453_074.35 },
  { roads: ["A5"], from: "Beli Manastir", to: "Svilaj", eur: 16_755_625.01 },
  { roads: ["A7"], from: "Rupa", to: "Matulji", eur: 4_144_198.91 },
];
