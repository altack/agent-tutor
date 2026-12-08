/**
 * What a figure page is served as. Split from the route because a Next route
 * file may export only its handlers, and because both halves deserve a test.
 */

/**
 * The page's own policy. `sandbox allow-scripts` gives it an opaque origin even
 * when opened directly; `default-src 'none'` gives it no network.
 */
export const FIGURE_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  "font-src data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join("; ");

/**
 * Additions of ours, written here rather than trusted from the page: tighter
 * margins (an Anatomy page is laid out to stand alone, with 64 px above and
 * 96 px below); no scrolling, because the frame is sized to the page and a
 * fractional pixel left over at a zoomed devicePixelRatio drew a scrollbar
 * that also swallowed the wheel; and a script that reports the page's height
 * so the frame can fit it. The parent checks that a message came from its own
 * frame; the height is the only thing it reads.
 */
const EMBED = `<style>.iso-page{margin:12px auto 16px!important}html,body{overflow:hidden!important}</style><script>(()=>{const send=()=>parent.postMessage({agentTutorFigure:{height:Math.ceil(document.documentElement.scrollHeight)}},"*");new ResizeObserver(send).observe(document.documentElement);addEventListener("load",send);send()})()</script>`;

/**
 * Inserted before the LAST `</body>`, never the first. An Anatomy page inlines
 * the kit (`kitScript()`), and the kit's own `pageHtml` template contains the
 * text `</body>`: splicing at the first match put this script inside the kit's,
 * whose `</script>` then closed the kit early. Every figure's script died with
 * "Unexpected end of input", and only a browser could show it.
 */
export function embed(html: string): string {
  const at = html.toLowerCase().lastIndexOf("</body>");
  return at < 0 ? html + EMBED : html.slice(0, at) + EMBED + html.slice(at);
}
