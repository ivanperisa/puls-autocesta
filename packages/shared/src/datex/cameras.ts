import { at, lang, latLon, list, payload, text, type LatLon, type Node } from "./xml";

/** A roadside camera from b2b.hac.cameras (HAC and Bina-Istra) or b2b.hak.cameras.datex. */
export type CameraPlace = {
  id: string;
  /** Still image, replaced about once a minute. */
  url: string;
  title: string | null;
  road: string | null;
  position: LatLon;
};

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
    out.push({ id, url, title: u.hostname === "kamere.binaistra.com" ? binaTitle(u.pathname) : (lang(cam?.cameraDescription, "hr") ?? lang(cam?.cameraTitle, "hr")), road: text(at(loc, "pointAlongLinearElement", "linearElement", "linearElementIdentifier")), position });
  }
  return out;
}
