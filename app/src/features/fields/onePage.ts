// One page about a parcel, for the PDF and the printer: its picture, its state and what to do. No coordinates,
// scores or forecasts. It is made on the phone itself, so it works without internet.
import { STATUS } from "@/constants/labels";
import { paper } from "@/constants/theme";
import type { FieldSquare } from "./types";

export type OnePage = {
  rtl: boolean;
  farm: string;
  today: string;
  parcel: string;
  state: string;
  stateColours: { text: string; tint: string };
  reason: string | null;
  todo: string;
  facts: string;
  picture: string;
  credit: string;
  squares: FieldSquare[];
};

const safe = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The squares as a drawing: only where they are to each other, never where they are on earth. */
function drawing(squares: FieldSquare[]): string {
  if (squares.length === 0) return "";
  const west = Math.min(...squares.map((s) => s.x));
  const north = Math.max(...squares.map((s) => s.y));
  const at = squares.map((s) => ({ x: (s.x - west) / 10, y: (north - s.y) / 10, fill: STATUS[s.status].solid }));
  const [w, h] = [Math.max(...at.map((p) => p.x)) + 1, Math.max(...at.map((p) => p.y)) + 1];
  return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-height:105mm">${at.map((p) => `<rect x="${p.x}" y="${p.y}" width=".94" height=".94" fill="${p.fill}"/>`).join("")}</svg>`;
}

export function onePage(p: OnePage): string {
  return `<!doctype html><html dir="${p.rtl ? "rtl" : "ltr"}" lang="${p.rtl ? "ar" : "en"}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${safe(p.parcel)}</title><style>
@page{size:A4;margin:16mm}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;box-sizing:border-box}
body{margin:0;font-family:"Readex Pro","Segoe UI",Tahoma,"Geeza Pro","Noto Naskh Arabic",Roboto,sans-serif;color:${paper.text};font-size:15px;line-height:1.6}
.top{display:flex;justify-content:space-between;color:${paper.quiet}}h1{margin:14px 0 8px;font-size:30px;line-height:1.3}
.state{display:inline-block;padding:4px 12px;border-radius:8px;font-weight:600;background:${p.stateColours.tint};color:${p.stateColours.text};margin-inline-end:8px}
.box{margin:18px 0;padding:14px 16px;border:1px solid ${paper.line};border-radius:12px;font-size:18px}.small{color:${paper.quiet};font-size:13px}svg{margin:14px 0;display:block}
</style></head><body><div class="top"><span>${safe(p.farm)}</span><span>${safe(p.today)}</span></div><h1>${safe(p.parcel)}</h1>
<div><span class="state">${safe(p.state)}</span>${p.reason ? `<span class="state">${safe(p.reason)}</span>` : ""}</div>${drawing(p.squares)}
<div class="box">${safe(p.todo)}</div><p>${safe(p.facts)}</p><p class="small">${safe(p.picture)} ${safe(p.credit)}</p></body></html>`;
}
