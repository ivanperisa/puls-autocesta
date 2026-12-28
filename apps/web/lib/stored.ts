import { useCallback, useEffect, useState } from "react";

/** A choice kept on the device. Unknown keys are dropped and new ones get their default. */
export function useStored<T extends Record<string, boolean>>(key: string, initial: T): [T, (v: T) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const old = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
      setValue((v) => Object.fromEntries(Object.entries(v).map(([k, d]) => [k, typeof old[k] === "boolean" ? old[k] : d])) as T);
    } catch {
      // The defaults stay.
    }
  }, [key]);
  const set = useCallback(
    (v: T) => {
      setValue(v);
      try {
        localStorage.setItem(key, JSON.stringify(v));
      } catch {
        // Private windows may refuse; the choice holds until the page closes.
      }
    },
    [key],
  );
  return [value, set];
}
