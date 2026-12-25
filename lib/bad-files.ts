import { readButtons } from "./buttons.ts";
import { readTabs } from "./tabs.ts";
import { readTheme } from "./theme.ts";

export const badFiles = (): string[] => {
  const [theme, tabs] = [readTheme().bad, readTabs().bad];
  return [...readButtons().bad.map((why) => `profile/buttons.json: ${why}`), ...(theme === null ? [] : [`profile/theme.json: ${theme}`]), ...(tabs === null ? [] : [`profile/pages/tabs.json: ${tabs}`])];
};
