export const ACT_HEADER = "x-twin-act";

export type Refusal = { status: 403 | 405 | 415; why: string };

export const isOwnHost = (host: string, port: number) => host === `127.0.0.1:${port}` || host === `localhost:${port}`;

export function refuse(req: Request, port: number): Refusal | null {
  const host = req.headers.get("host") ?? "";
  if (!isOwnHost(host, port)) return { status: 403, why: "wrong host" };
  if (req.method !== "GET" && req.method !== "POST") return { status: 405, why: "method not allowed" };
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  const isApi = new URL(req.url).pathname.startsWith("/api/");
  const isOpening = req.method === "GET" && !isApi && req.headers.get("sec-fetch-mode") === "navigate" && req.headers.get("sec-fetch-dest") === "document";
  if (site !== null && site !== "same-origin" && site !== "none" && !isOpening) return { status: 403, why: "another site" };
  if (origin !== null && origin !== `http://${host}`) return { status: 403, why: "another origin" };
  if (req.method === "GET") return null;
  if (origin === null) return { status: 403, why: "no origin" };
  if (req.headers.get(ACT_HEADER) !== "1") return { status: 403, why: "not from this page" };
  if ((req.headers.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() !== "application/json") return { status: 415, why: "not JSON" };
  return null;
}

export const SECURITY_HEADERS = {
  "content-security-policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cross-origin-resource-policy": "same-origin",
  "cross-origin-opener-policy": "same-origin",
  "cache-control": "no-store",
} as const;
