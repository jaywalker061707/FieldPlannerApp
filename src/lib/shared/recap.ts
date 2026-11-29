/**
 * Reads a pasted Copilot recap. The briefing tells Copilot to use these
 * headings; anything that doesn't fit lands in the summary so nothing
 * pasted is ever lost.
 */
export type ParsedRecap = {
  summary: string;
  attendees: string;
  learned: string;
  nextSteps: string[];
};

const HEADINGS: [keyof ParsedRecap, RegExp][] = [
  ["summary", /^(summary|overview)\b/i],
  ["attendees", /^(who was there|attendees|people|contacts?)\b/i],
  ["learned", /^(what we learned|learned|notes|details|current setup)\b/i],
  ["nextSteps", /^(next steps?|follow[- ]?ups?|action items?)\b/i],
];

export function parseRecap(text: string): ParsedRecap {
  const out: Record<keyof ParsedRecap, string[]> = { summary: [], attendees: [], learned: [], nextSteps: [] };
  let current: keyof ParsedRecap = "summary";
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim().replace(/^#+\s*/, "").replace(/^\*\*(.+?)\*\*/, "$1");
    if (!line) continue;
    const heading = HEADINGS.find(([, re]) => re.test(line));
    if (heading) {
      current = heading[0];
      const rest = line.replace(heading[1], "").replace(/^[\s:–—-]+/, "").trim();
      if (rest) out[current].push(rest);
      continue;
    }
    out[current].push(line);
  }
  const clean = (l: string) => l.replace(/^([-*•]|\d+[.)])\s*/, "").trim();
  return {
    summary: out.summary.map(clean).join(" "),
    attendees: out.attendees.map(clean).join("\n"),
    learned: out.learned.map(clean).join("\n"),
    nextSteps: out.nextSteps.map(clean).filter(Boolean),
  };
}
