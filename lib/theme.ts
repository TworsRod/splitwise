// Light / Dark / Auto. Auto leaves the choice to the phone; the other two set data-theme on <html>.
export type Theme = "auto" | "light" | "dark";
const COLOURS = { light: "#f1f4f6", dark: "#060a08" };

export const getTheme = (): Theme => {
  try { const t = localStorage.getItem("theme"); return t === "light" || t === "dark" ? t : "auto"; } catch { return "auto"; }
};

export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === "auto") root.removeAttribute("data-theme"); else root.setAttribute("data-theme", t);
  // the browser bar follows too. Our own tag, first in <head> so it wins: React owns the others, and removing one crashes the next page change
  document.getElementById("theme-colour")?.remove();
  if (t === "auto") return;
  const m = document.createElement("meta");
  m.id = "theme-colour"; m.name = "theme-color"; m.content = COLOURS[t];
  // React adopts a tag that matches one of its own by name and colour, then removes it on the next page; this keeps it off ours
  m.setAttribute("property", "app-theme");
  document.head.prepend(m);
}

export function setTheme(t: Theme) {
  try { if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t); } catch { /* private mode */ }
  applyTheme(t);
}

// Runs before the page paints so there's no flash of the wrong theme.
export const THEME_BOOT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark"){document.documentElement.setAttribute("data-theme",t);var m=document.createElement("meta");m.id="theme-colour";m.name="theme-color";m.setAttribute("property","app-theme");m.content=t==="dark"?"${COLOURS.dark}":"${COLOURS.light}";document.head.prepend(m)}}catch(e){}`;
