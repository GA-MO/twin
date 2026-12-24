import { readButtons } from "./buttons.ts";
import { readTheme } from "./theme.ts";

export const badFiles = (): string[] => {
  const { bad } = readTheme();
  return [...readButtons().bad.map((why) => `profile/buttons.json: ${why}`), ...(bad === null ? [] : [`profile/theme.json: ${bad}`])];
};
