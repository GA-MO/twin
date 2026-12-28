const KEPT_MS = 2000;

type Sheet = { picture: Promise<ImageBitmap>; users: number; away: ReturnType<typeof setTimeout> | undefined };
const sheets = new Map<string, Sheet>();

async function load(src: string): Promise<ImageBitmap> {
  const r = await fetch(src);
  if (!r.ok) throw new Error(`${src} ${r.status}`);
  return createImageBitmap(await r.blob());
}

function forget(src: string, sheet: Sheet) {
  if (sheets.get(src) === sheet) sheets.delete(src);
  sheet.picture.then((p) => p.close(), () => {});
}

export function borrowSheet(src: string): { picture: Promise<ImageBitmap>; done: () => void } {
  const sheet = sheets.get(src) ?? { picture: load(src), users: 0, away: undefined };
  sheets.set(src, sheet);
  clearTimeout(sheet.away);
  sheet.users++;
  sheet.picture.catch(() => sheets.get(src) === sheet && sheets.delete(src));
  return {
    picture: sheet.picture,
    done() {
      sheet.users--;
      if (!sheet.users) sheet.away = setTimeout(() => forget(src, sheet), KEPT_MS);
    },
  };
}
