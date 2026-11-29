import { addDays, pad } from "./dates";
import type { Stop } from "./types";

const icsEsc = (t: unknown) =>
  String(t || "").replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");

export function icsEvent(s: Stop, location: string): string {
  const d = s.date.replace(/-/g, "");
  let dt: string;
  if (s.time) {
    const [h, m] = s.time.split(":").map(Number);
    const end = h * 60 + m + 30;
    dt = `DTSTART:${d}T${pad(h)}${pad(m)}00\r\nDTEND:${d}T${pad(Math.floor(end / 60))}${pad(end % 60)}00`;
  } else {
    dt = `DTSTART;VALUE=DATE:${d}\r\nDTEND;VALUE=DATE:${addDays(s.date, 1).replace(/-/g, "")}`;
  }
  const stamp = new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15) + "Z";
  const summary = (s.activity && s.activity !== "Visit" ? s.activity + ": " : "Visit: ") + (s.business || "");
  return `BEGIN:VEVENT\r\nUID:${s.id}@fieldplanner\r\nDTSTAMP:${stamp}\r\n${dt}\r\nSUMMARY:${icsEsc(summary)}\r\nLOCATION:${icsEsc(location)}\r\nDESCRIPTION:${icsEsc(s.notes || "")}\r\nEND:VEVENT`;
}

export function icsCalendar(events: string[]): string {
  return `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//BeeLine Field Planner//EN\r\n${events.join("\r\n")}\r\nEND:VCALENDAR\r\n`;
}
