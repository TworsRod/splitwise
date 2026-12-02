"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

// Drawn on the phone itself; the text never leaves the device.
export default function Qr({ text, label, size = 220 }: { text: string; label: string; size?: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toDataURL(text, { margin: 2, width: size, errorCorrectionLevel: "M" }).then((u) => live && setSrc(u)).catch(() => {});
    return () => { live = false; };
  }, [text, size]);
  // eslint-disable-next-line @next/next/no-img-element -- a generated data URL, nothing to optimise
  return src ? <img src={src} alt={label} width={size} height={size} className="rounded-xl bg-white" /> : <div style={{ width: size, height: size }} />;
}
