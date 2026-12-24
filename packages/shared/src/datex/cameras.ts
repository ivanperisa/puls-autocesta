import { at, lang, latLon, list, payload, text, type LatLon, type Node } from "./xml";

/** A roadside camera from b2b.hac.cameras (HAC and Bina-Istra) or b2b.hak.cameras.datex. */
export type CameraPlace = {
  id: string;
  /** Still image, replaced about once a minute. */
  url: string;
  title: string | null;
  road: string | null;
  position: LatLon;
  /** Carriageway the camera belongs to; null when the source does not say or contradicts itself. */
  way?: CameraWay | null;
};

export type CameraWay = {
  /** Where that carriageway leads: "Dubrovnik". */
  to: string;
  /** Same direction as the kilometre posts. */
  increasing: boolean;
  /** Where the other carriageway leads. */
  from: string;
  /** Pole and number on it: some cameras are listed twice. */
  spot: string;
};

/** HAC's camera names: "A1 5 DU 049+914  Čvor Novigrad VK01". */
const TO: Record<string, string> = { DU: "Dubrovnik", ZG: "Zagreb", LIP: "Lipovac", BRE: "Bregana", ŽUT: "Žuta Lokva", RUP: "Rupa", RI: "Rijeka", GOR: "Goričan", SVI: "Svilaj", OS: "Osijek", SK: "Sisak", JAK: "Jakuševec" };
/** Codes with and against the kilometre posts. */
const POSTS: Record<string, [string, string[]]> = { A1: ["DU", ["ZG"]], A3: ["LIP", ["BRE"]], A4: ["ZG", ["GOR"]], A5: ["SVI", ["OS"]], A6: ["RI", ["ZG"]], A7: ["ŽUT", ["RUP"]], A11: ["SK", ["JAK", "ZG"]] };

export function cameraWay(name: string | null, road: string | null, relative: string | null): CameraWay | null {
  const m = name?.match(/^A\s?\d+\s+(?:\d+\s+)?(\p{L}+)\s+(?:(\d+\+\d+)\s+)?(.*)$/u);
  const posts = road ? POSTS[road] : undefined;
  if (!m || !posts) return null;
  const code = m[1]!.toUpperCase();
  const increasing = posts[0] === code;
  if (!increasing && !posts[1].includes(code)) return null;
  if (relative !== (increasing ? "aligned" : "opposite")) return null;
  return { to: TO[code]!, from: TO[increasing ? posts[1][0]! : posts[0]]!, increasing, spot: `${road} ${code} ${m[2] ?? ""} ${m[3]!.replace(/\s+/g, " ")}` };
}

const HOSTS = new Set(["cro3-tmp.hac.hr", "kamere.binaistra.com", "www.hak.hr"]);

const SPELLING: [RegExp, string][] = [[/Cvor/, "Čvor"], [/NovaVas/, "Nova Vas"], [/Zminj/, "Žminj"], [/Rogovici/, "Rogovići"]];

/** Bina-Istra calls every camera "Prometna kamera"; the file name says where it is: /CCTV29_Cvor_Vodnjan_jug.jpg */
function binaTitle(path: string): string {
  const name = path.replace(/^\/CCTV\d+_|\d*\.jpg$/g, "").replaceAll("_", " ");
  return SPELLING.reduce((s, [re, to]) => s.replace(re, to), name);
}

export function parseCameras(xml: string): CameraPlace[] {
  const out: CameraPlace[] = [];
  for (const c of list<Node>(payload(xml, "PredefinedLocationsPublication").predefinedLocationContainer)) {
    const cam = at(c, "predefinedLocationContainerExtension", "trafficCameraRecord") as Node | undefined;
    const loc = c.location as Node | undefined;
    const position = latLon(at(loc, "pointByCoordinates", "pointCoordinates")) ?? latLon(at(loc, "locationForDisplay"));
    const id = text(cam?.cameraId) ?? text(c["@id"]);
    const url = text(cam?.stillImageUrl);
    if (!id || !url || !position || !URL.canParse(url)) continue;
    const u = new URL(url);
    if (u.protocol !== "https:" || !HOSTS.has(u.hostname)) continue; // the site only loads pictures from these
    const road = text(at(loc, "pointAlongLinearElement", "linearElement", "linearElementIdentifier"));
    out.push({ id, url, title: u.hostname === "kamere.binaistra.com" ? binaTitle(u.pathname) : (lang(cam?.cameraDescription, "hr") ?? lang(cam?.cameraTitle, "hr")), road, position, way: cameraWay(lang(cam?.cameraTitle, "hr"), road, text(at(loc, "pointAlongLinearElement", "directionRelativeAtPoint"))) });
  }
  return out;
}
