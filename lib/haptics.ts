// A tiny tap buzz. Android uses vibrate(); iOS 18+ Safari gives a light haptic when a hidden
// <input type="checkbox" switch> is toggled from a tap. Anywhere else this quietly does nothing.
let sw: HTMLLabelElement | null = null;
// times > 1 repeats the tap (2 = done, 3 = something needs attention), like the expense logger does.
export function haptic(times = 1) {
  tap(times === 1 ? 8 : 18);
  for (let k = 1; k < times; k++) setTimeout(() => tap(18), k * 110);
}
function tap(ms: number) {
  try {
    if (typeof navigator === "undefined") return;
    if (navigator.vibrate) { navigator.vibrate(ms); return; }
    if (!sw) {
      sw = document.createElement("label");
      sw.setAttribute("aria-hidden", "true");
      sw.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
      const i = document.createElement("input");
      i.type = "checkbox"; i.setAttribute("switch", ""); i.tabIndex = -1;
      sw.appendChild(i); document.body.appendChild(sw);
    }
    const had = document.activeElement as HTMLElement | null;
    sw.click();
    // some engines move focus to the switch: give it back to whatever was being used
    if (had && document.activeElement !== had) had.focus({ preventScroll: true });
  } catch { /* haptics are optional */ }
}
