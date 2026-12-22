import { useSyncExternalStore } from "react";

const wide = matchMedia("(min-width:981px)");

export const useIsWide = () =>
  useSyncExternalStore(
    (l) => {
      wide.addEventListener("change", l);
      return () => wide.removeEventListener("change", l);
    },
    () => wide.matches,
  );
