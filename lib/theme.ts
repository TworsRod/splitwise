// Light / Dark / Auto. Auto leaves the choice to the phone; the other two set data-theme on <html>.
export type Theme = "auto" | "light" | "dark";
const COLOURS = { light: "#f1f4f6", dark: "#060a08" };

export const getTheme = (): Theme => {
  try { const t = localStorage.getItem("theme"); return t === "light" || t === "dark" ? t : "auto"; } catch { return "auto"; }
};

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
  // the browser bar follows too: a fixed colour when overridden, the phone's own scheme otherwise
  const dark = t === "auto" ? matchMedia("(prefers-color-scheme: dark)").matches : t === "dark";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const m = document.createElement("meta");
  m.name = "theme-color"; m.content = dark ? COLOURS.dark : COLOURS.light;
  document.head.appendChild(m);
}

export function setTheme(t: Theme) {
  try { if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t); } catch { /* private mode */ }
  applyTheme(t);
}

// Runs before the page paints so there's no flash of the wrong theme.
export const THEME_BOOT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);document.querySelectorAll('meta[name="theme-color"]').forEach(function(m){m.setAttribute("content",t==="dark"?"${COLOURS.dark}":"${COLOURS.light}");m.removeAttribute("media")})}}catch(e){}`;
