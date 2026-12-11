/**
 * When two addresses are the same page, for the Create page's duplicate check
 * and the server's. Pure, so the browser and the server share it.
 *
 * The same: http or https, with or without "www.", a trailing slash, an
 * #anchor, a default port, letter case in the host. Different: another path
 * or another query string (?page=2 is another page).
 */
export function pageKey(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^www\./, "");
  const port = url.port ? `:${url.port}` : "";
  const path = url.pathname.replace(/\/+$/, "") || "/";
  return `${host}${port}${path}${url.search}`;
}

/** The most pages one course takes as sources. */
export const MAX_PAGES = 20;
