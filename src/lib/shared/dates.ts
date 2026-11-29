export const pad = (n: number) => String(n).padStart(2, "0");
export const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const todayStr = () => fmtDate(new Date());
export const addDays = (s: string, n: number) => {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
};
export const mondayOf = (s: string) => {
  const d = parseDate(s);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return fmtDate(d);
};
export const niceDay = (s: string) =>
  parseDate(s).toLocaleDateString(undefined, { weekday: "long", month: "numeric", day: "numeric" });
export const shortDay = (s: string) =>
  parseDate(s).toLocaleDateString(undefined, { weekday: "short", month: "numeric", day: "numeric" });
export const monthLabel = (s: string) =>
  parseDate(s).toLocaleDateString(undefined, { month: "long", year: "numeric" });
export function fmtTime(t?: string) {
  if (!t) return "";
  let [h] = t.split(":").map(Number);
  const m = Number(t.split(":")[1]);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${pad(m)} ${ap}`;
}
/** Calendar grid 7:00 AM to 5:00 PM in half hours. */
export function slotTimes(start = 7, end = 17) {
  const out: string[] = [];
  for (let h = start; h < end; h++) for (const m of [0, 30]) out.push(`${pad(h)}:${pad(m)}`);
  return out;
}
/** Time picker choices, 6:00 AM to 7:30 PM. */
export function timeChoices() {
  const out: string[] = [];
  for (let h = 6; h <= 19; h++) for (const m of [0, 30]) out.push(`${pad(h)}:${pad(m)}`);
  return out;
}
