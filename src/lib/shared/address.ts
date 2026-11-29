/* Best-effort town and ZIP from a freeform US address (ported as-is). */
const US_STATE_ABBR = new Set(
  "AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC".split(" "),
);
const TOWN_PREFIX_WORDS = new Set(["MC", "MAC", "MT", "MOUNT", "PORT", "NEW", "SAINT", "FORT", "LAKE"]);
const ADDR_NOISE_WORDS = new Set(
  "STE SUITE UNIT APT BLDG BUILDING FL FLOOR RM ROOM FRNT REAR OFC OFFICE STORE ST AVE AVENUE RD ROAD DR DRIVE LN LANE CT CIR CIRCLE BLVD PL PLACE TER TERRACE WAY HWY PIKE TRL TRAIL PKWY".split(" "),
);
const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const smartCase = (w: string) => (/[a-z]/.test(w) && /[A-Z]/.test(w.slice(1)) ? w : titleCase(w));

export function guessTown(address?: string): string {
  if (!address) return "";
  const clean = address.replace(/,/g, " ").replace(/([A-Za-z]{2})(\d{5}(-\d{4})?)\b/, "$1 $2").trim();
  const toks = clean.split(/\s+/).filter(Boolean);
  let stIdx = -1;
  for (let i = toks.length - 1; i >= 1; i--) {
    if (US_STATE_ABBR.has(toks[i].toUpperCase())) {
      stIdx = i;
      break;
    }
  }
  if (stIdx < 1) return "";
  const after = toks[stIdx + 1];
  if (after && !/^\d{5}(-\d{4})?$/.test(after)) return "";
  const end = stIdx - 1;
  if (end < 0 || ADDR_NOISE_WORDS.has(toks[end].toUpperCase())) return "";
  const words = [toks[end]];
  if (end - 1 >= 0) {
    const prev = toks[end - 1].toUpperCase().replace(/\.$/, "");
    if (TOWN_PREFIX_WORDS.has(prev)) {
      words.unshift(toks[end - 1]);
      if ((prev === "MC" || prev === "MAC") && words.length === 2)
        return (prev === "MC" ? "Mc" : "Mac") + smartCase(words[1]);
    }
  }
  return words.map(smartCase).join(" ");
}

export function zipOf(address?: string): string {
  if (!address) return "";
  const clean = String(address).replace(/([A-Za-z]{2})(\d{5}(-\d{4})?)\b/, "$1 $2");
  const m = clean.match(/\d{5}(?!\d)/g);
  return m ? m[m.length - 1] : "";
}

export type LocationOption = { zip: string; label: string; count: number };

export function locationOptions(addresses: (string | undefined)[]): LocationOption[] {
  const groups: Record<string, { count: number; labels: Record<string, number> }> = {};
  for (const a of addresses) {
    const zip = zipOf(a);
    if (!zip) continue;
    const g = (groups[zip] ??= { count: 0, labels: {} });
    g.count++;
    const guess = guessTown(a);
    if (guess) g.labels[guess] = (g.labels[guess] || 0) + 1;
  }
  return Object.keys(groups)
    .map((zip) => {
      const g = groups[zip];
      let label = zip,
        best = 0;
      for (const name in g.labels)
        if (g.labels[name] > best) {
          best = g.labels[name];
          label = name;
        }
      return { zip, label, count: g.count };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export const mapUrl = (q: string) =>
  "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
