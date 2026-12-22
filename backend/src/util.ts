export const pad = (n: number, w = 4) => String(n).padStart(w, '0');
export const startOfDay = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1, 2)}-${pad(d.getDate(), 2)}`;
/** Plant shifts: A 06-14, B 14-22, C 22-06 (C belongs to the date it started on). Timezone = process TZ (set TZ env). */
export function shiftInfo(now = new Date()) {
  const h = now.getHours(); const d = new Date(now);
  if (h < 6) d.setDate(d.getDate() - 1);
  return { date: ymd(d), shift: h >= 6 && h < 14 ? 'A' : h >= 14 && h < 22 ? 'B' : 'C' };
}
export const who = (req: any) => req.user?.name || req.body?.by || 'operator';
export const num = (v: any, d = 0) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
