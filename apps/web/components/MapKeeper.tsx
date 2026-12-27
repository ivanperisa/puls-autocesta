"use client";

import { usePathname } from "next/navigation";
import { useState } from "react";
import { Home } from "./Home";

/**
 * The map page lives in the layout: once opened it stays, hidden, while other pages are read,
 * so coming back does not load the map again or lose the place, the segment and the trip.
 */
export function MapKeeper() {
  const here = usePathname() === "/";
  const [opened, setOpened] = useState(here);
  if (here && !opened) setOpened(true);
  return opened || here ? <Home away={!here} /> : null;
}
