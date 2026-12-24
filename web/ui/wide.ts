import { useSyncExternalStore } from "react";

const watching = (query: string) => {
  const media = matchMedia(query);
  const subscribe = (l: () => void) => {
    media.addEventListener("change", l);
    return () => media.removeEventListener("change", l);
  };
  return () => useSyncExternalStore(subscribe, () => media.matches);
};

export const useIsWide = watching("(min-width:981px)");
export const useIsPhone = watching("(max-width:720px)");
