const COLOURS = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)/g;
const READABLE = 3, LIGHT = "#fff", DARK = "#16181d";
const pixel = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });

function rgbaOf(colour) {
  pixel.clearRect(0, 0, 1, 1);
  pixel.fillStyle = colour;
  pixel.fillRect(0, 0, 1, 1);
  return [...pixel.getImageData(0, 0, 1, 1).data];
}
const lightOf = (colour) => {
  const [r, g, b] = rgbaOf(colour).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

function painted(grid) {
  const layers = [document.documentElement, document.body, grid].flatMap((el) => [null, "::before", "::after"].map((part) => getComputedStyle(el, part))).filter((s) => s.content !== "none");
  const seen = [];
  for (const { backgroundImage, backgroundColor } of layers.toReversed()) {
    if (backgroundImage.includes("url(")) return { hasPicture: true, isBare: false, lights: [] };
    const colours = backgroundImage.match(COLOURS) ?? [], isSolid = (colour) => rgbaOf(colour)[3] === 255;
    seen.push(...colours, backgroundColor);
    if (isSolid(backgroundColor) || (colours.length > 0 && colours.every(isSolid))) break;
  }
  return { hasPicture: false, isBare: seen.every((colour) => rgbaOf(colour)[3] === 0), lights: seen.filter((colour) => rgbaOf(colour)[3] > 127).map(lightOf) };
}

export function labelOn(grid, name) {
  const own = getComputedStyle(name).color, isChosen = own !== getComputedStyle(document.body).color;
  const { hasPicture, isBare, lights } = painted(grid);
  if (hasPicture) return isChosen ? { colour: own } : { colour: LIGHT, isOver: true, hasHalo: true };
  if (!lights.length && !isBare && isChosen) return { colour: own };
  const under = lights.length ? lights.reduce((sum, light) => sum + light, 0) / lights.length : lightOf(getComputedStyle(document.documentElement).getPropertyValue("--twin-ink"));
  if (contrast(lightOf(own), under) >= READABLE) return { colour: own };
  return { colour: [LIGHT, DARK].toSorted((a, b) => contrast(lightOf(b), under) - contrast(lightOf(a), under))[0], isOver: true };
}
