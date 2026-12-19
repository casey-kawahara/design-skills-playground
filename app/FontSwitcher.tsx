"use client";

// TEMPORARY: lets Casey compare UI fonts on the preview. Remove before merging.
import { useEffect, useState } from "react";

const OPTIONS = [
  { id: "system", label: "System font (current)" },
  { id: "quiet", label: "System font, toned down" },
  { id: "plex", label: "IBM Plex Sans" },
  { id: "plexmono", label: "IBM Plex Mono" },
  { id: "jetbrains", label: "JetBrains Mono" },
];
const KEY = "dsp:font-trial";

export default function FontSwitcher() {
  const [font, setFont] = useState("system");
  useEffect(() => {
    const q = new URLSearchParams(location.search).get("font");
    const saved = q || localStorage.getItem(KEY);
    if (saved && OPTIONS.some((o) => o.id === saved)) setFont(saved);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.font = font;
    localStorage.setItem(KEY, font);
  }, [font]);
  return (
    <div className="font-trial">
      <span>Font</span>
      <select value={font} onChange={(e) => setFont(e.target.value)} aria-label="UI font">
        {OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>{o.label}</option>
        ))}
      </select>
    </div>
  );
}
