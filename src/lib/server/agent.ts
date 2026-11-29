import { zipOf, guessTown } from "@/lib/shared/address";
import { isEvent, moveTo, ordChanges, sortByRoute } from "@/lib/shared/order";
import { buildTimeline, customerContacts, customerFiles } from "@/lib/shared/timeline";
import {
  ACT_STATUSES,
  ACTIVITIES,
  PRIORITIES,
  type Action,
  type BaseRecord,
  type Collection,
  type Contact,
  type Customer,
  type Day,
  type Note,
  type Settings,
  type Stop,
} from "@/lib/shared/types";
import { applyOrder } from "@/lib/shared/route";
import { applyChanges, getRecord, listRecords } from "./records";
import { optimizeRoute } from "./routing";

/**
 * What the Copilot agent can do, as MCP tools. The rules:
 * - It can look anything up, add things, and rearrange the plan.
 * - It can never delete anything, and never rewrites Jay's own notes.
 * - It can't move or reorder stops on days that are already past.
 * - Every change is tagged "by Copilot" and can be undone from the app.
 */

export const MAX_CHANGES_PER_CALL = 50;
const TZ = process.env.PLANNER_TIMEZONE || "America/New_York";

export class ToolError extends Error {}

type Json = Record<string, unknown>;
type ToolDef = { name: string; description: string; write: boolean; inputSchema: Json; run: (args: Json) => Promise<unknown> };

const uid = () => crypto.randomUUID();
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const norm = (v: unknown) => s(v).toLowerCase();

export function todayIn(tz = TZ, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isTime = (v: unknown): v is string => typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);

function requireDate(v: unknown, field: string): string {
  if (!isDate(v)) throw new ToolError(`${field} must be a date like 2026-12-01.`);
  return v;
}
function notPast(date: string) {
  if (date < todayIn()) throw new ToolError(`${date} is in the past. Past days are locked so the visit record stays accurate.`);
}

/* ---------------- loading ---------------- */

async function all() {
  const [customers, stops, actions, days, notes, settings] = await Promise.all([
    listRecords("customers"),
    listRecords("stops"),
    listRecords("actions"),
    listRecords("days"),
    listRecords("notes"),
    listRecords("settings"),
  ]);
  return {
    customers: customers as Customer[],
    stops: stops as Stop[],
    actions: actions as Action[],
    days: days as Day[],
    notes: notes as Note[],
    settings: settings as Settings[],
  };
}

async function findCustomer(args: Json): Promise<Customer> {
  const id = s(args.customer_id);
  if (id) {
    const c = (await getRecord("customers", id)) as Customer | null;
    if (!c || c.deleted) throw new ToolError(`No customer with id ${id}.`);
    return c;
  }
  const name = norm(args.customer_name ?? args.business);
  if (!name) throw new ToolError("Give customer_id (best) or customer_name.");
  const list = (await listRecords("customers")) as Customer[];
  const exact = list.filter((c) => norm(c.name) === name);
  if (exact.length === 1) return exact[0];
  const partial = list.filter((c) => norm(c.name).includes(name));
  if (partial.length === 1) return partial[0];
  if (!partial.length) throw new ToolError(`No customer matches "${args.customer_name ?? args.business}". Use find_customers, or add_customer.`);
  throw new ToolError(`Several customers match: ${partial.slice(0, 8).map((c) => `${c.name} (${c.id})`).join("; ")}. Use customer_id.`);
}

/* ---------------- writing ---------------- */

async function write(changes: { collection: Collection; record: BaseRecord }[]) {
  if (changes.length > MAX_CHANGES_PER_CALL) {
    throw new ToolError(`That would change ${changes.length} records; the limit is ${MAX_CHANGES_PER_CALL} per call. Do it in smaller parts.`);
  }
  const now = Date.now();
  const stamped = changes.map((c, i) => ({
    collection: c.collection,
    record: { ...c.record, deleted: false, updatedAt: Math.max(now + i, (c.record.updatedAt || 0) + 1), by: "copilot" },
  }));
  await applyChanges(stamped, "copilot");
  return stamped.map((c) => c.record);
}

/* ---------------- shapes returned to the agent ---------------- */

function customerSummary(c: Customer) {
  const main = customerContacts(c).find((p) => p.main);
  return {
    customer_id: c.id,
    name: c.name,
    address: c.address || "",
    town: guessTown(c.address) || zipOf(c.address) || "",
    account: c.account || "",
    main_contact: main ? { name: main.name, phone: main.phone, email: main.email } : null,
    last_visit: c.lastVisit || null,
    standing: c.standing || "",
  };
}

function stopShape(st: Stop, position?: number) {
  return {
    stop_id: st.id,
    position,
    date: st.date,
    time: st.time || null,
    business: st.business || "",
    customer_id: st.customerId || null,
    activity: st.activity || "Visit",
    status: st.status || "Planned",
    priority: !!st.priority,
    notes: st.notes || "",
    address: st.address || "",
    added_by: st.by === "copilot" ? "Copilot" : "Jay",
  };
}

function actionShape(a: Action) {
  return {
    action_id: a.id,
    customer_id: a.customerId || null,
    business: a.business || "",
    description: a.desc,
    priority: a.priority || "Medium",
    status: a.status || "Open",
    due: a.due || null,
    notes: a.notes || "",
    added_by: a.by === "copilot" ? "Copilot" : "Jay",
  };
}

/* ---------------- the tools ---------------- */

const str = (description: string) => ({ type: "string", description });
const obj = (properties: Json, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const custRef = {
  customer_id: str("The customer's id (from find_customers). Best way to pick a customer."),
  customer_name: str("The business name, if you don't have the id. Must match one customer."),
};

export const TOOLS: ToolDef[] = [
  {
    name: "find_customers",
    write: false,
    description: "Search customers by name, address, contact or account number. Can also list customers not visited in N days, or in one ZIP code.",
    inputSchema: obj({
      query: str("Words to search for. Leave empty to list all."),
      zip: str("Only customers in this 5-digit ZIP code."),
      not_visited_in_days: { type: "integer", minimum: 1, description: "Only customers whose last visit is older than this many days (or never)." },
      limit: { type: "integer", minimum: 1, maximum: 200, description: "Most results to return (default 25)." },
    }),
    async run(a) {
      let list = (await listRecords("customers")) as Customer[];
      const q = norm(a.query);
      if (q) list = list.filter((c) => norm([c.name, c.address, c.contact, c.account, c.email].join(" ")).includes(q));
      if (s(a.zip)) list = list.filter((c) => zipOf(c.address) === s(a.zip));
      if (typeof a.not_visited_in_days === "number") {
        const d = new Date();
        d.setDate(d.getDate() - a.not_visited_in_days);
        const cutoff = d.toISOString().slice(0, 10);
        list = list.filter((c) => !c.lastVisit || c.lastVisit < cutoff);
      }
      list.sort((x, y) => x.name.localeCompare(y.name));
      const limit = typeof a.limit === "number" ? a.limit : 25;
      return { total: list.length, customers: list.slice(0, limit).map(customerSummary) };
    },
  },
  {
    name: "get_customer",
    write: false,
    description: "Everything about one customer: contacts, the At a glance card, open action items, file names, and the full history (visits, recaps, notes, actions), newest first.",
    inputSchema: obj({ ...custRef, history_limit: { type: "integer", minimum: 1, maximum: 500, description: "Most history entries to return (default 100)." } }),
    async run(a) {
      const c = await findCustomer(a);
      const data = await all();
      const history = buildTimeline(c, data).slice(0, typeof a.history_limit === "number" ? a.history_limit : 100);
      return {
        ...customerSummary(c),
        contacts: customerContacts(c),
        at_a_glance: { current_setup: c.setup || "", pain_points: c.painPoints || "", standing: c.standing || "", general_notes: c.notes || "" },
        open_action_items: data.actions.filter((x) => x.customerId === c.id && x.status !== "Done").map(actionShape),
        files: customerFiles(c).map((f) => f.name),
        history: history.map((h) => ({
          date: h.date,
          type: h.kind,
          title: h.title,
          text: h.detail,
          status: h.status,
          by: h.author,
          ...(h.note ? { attendees: h.note.attendees, learned: h.note.learned, next_steps: h.note.nextSteps } : {}),
        })),
      };
    },
  },
  {
    name: "get_day_plan",
    write: false,
    description: "The plan for one day: business stops in route order (position 1 is first), other events like lunch or drive time, and the day's title.",
    inputSchema: obj({ date: str("The day, like 2026-12-01. Defaults to today.") }),
    async run(a) {
      const date = a.date ? requireDate(a.date, "date") : todayIn();
      const data = await all();
      const day = data.stops.filter((x) => x.date === date);
      return {
        date,
        title: data.days.find((d) => d.date === date)?.title || "",
        stops: sortByRoute(day.filter((x) => !isEvent(x))).map((x, i) => stopShape(x, i + 1)),
        events: day.filter(isEvent).map((x) => ({ time: x.time || null, activity: x.activity, notes: x.notes || "" })),
      };
    },
  },
  {
    name: "get_week_plan",
    write: false,
    description: "The plan for seven days starting on a date (default: this Monday), stops in route order.",
    inputSchema: obj({ start_date: str("First day, like 2026-11-30.") }),
    async run(a) {
      const today = todayIn();
      let start = a.start_date ? requireDate(a.start_date, "start_date") : today;
      if (!a.start_date) {
        const d = new Date(today + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
        start = d.toISOString().slice(0, 10);
      }
      const data = await all();
      const days = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start + "T12:00:00Z");
        d.setUTCDate(d.getUTCDate() + i);
        const date = d.toISOString().slice(0, 10);
        days.push({
          date,
          title: data.days.find((x) => x.date === date)?.title || "",
          stops: sortByRoute(data.stops.filter((x) => x.date === date && !isEvent(x))).map((x, k) => stopShape(x, k + 1)),
        });
      }
      return { days };
    },
  },
  {
    name: "list_action_items",
    write: false,
    description: "Action items (follow-ups). Defaults to open ones, highest priority and soonest due first.",
    inputSchema: obj({ status: { type: "string", enum: ["open", "done", "all"] }, ...custRef }),
    async run(a) {
      let list = (await listRecords("actions")) as Action[];
      if (a.customer_id || a.customer_name) {
        const c = await findCustomer(a);
        list = list.filter((x) => x.customerId === c.id);
      }
      const status = s(a.status) || "open";
      if (status === "open") list = list.filter((x) => x.status !== "Done");
      if (status === "done") list = list.filter((x) => x.status === "Done");
      const pri: Record<string, number> = { High: 0, Medium: 1, Low: 2 };
      list.sort((x, y) => (pri[x.priority || "Medium"] ?? 1) - (pri[y.priority || "Medium"] ?? 1) || String(x.due || "9999").localeCompare(String(y.due || "9999")));
      return { total: list.length, action_items: list.map(actionShape) };
    },
  },

  /* ---------- writes ---------- */
  {
    name: "add_customer",
    write: true,
    description: "Add a new customer. If one with the same name already exists, nothing is added and the existing one is returned.",
    inputSchema: obj(
      {
        name: str("Business name."),
        address: str("Street, town, state and ZIP if known."),
        account: str("Account number."),
        contact_name: str("Main contact's name."),
        contact_role: str("Main contact's role."),
        phone: str("Main contact's phone."),
        email: str("Main contact's email."),
      },
      ["name"],
    ),
    async run(a) {
      const name = s(a.name);
      if (!name) throw new ToolError("name is required.");
      const list = (await listRecords("customers")) as Customer[];
      const existing = list.find((c) => norm(c.name) === norm(name));
      if (existing) return { added: false, reason: "A customer with this name already exists.", customer: customerSummary(existing) };
      const contacts: Contact[] = s(a.contact_name) || s(a.phone) || s(a.email)
        ? [{ id: uid(), name: s(a.contact_name), role: s(a.contact_role), phone: s(a.phone), email: s(a.email), main: true }]
        : [];
      const c: Customer = {
        id: uid(),
        updatedAt: 0,
        name,
        account: s(a.account),
        address: s(a.address),
        contact: s(a.contact_name),
        phone: s(a.phone),
        email: s(a.email),
        billLink: "",
        lastVisit: "",
        notes: "",
        contacts,
      };
      const [saved] = await write([{ collection: "customers", record: c }]);
      return { added: true, customer: customerSummary(saved as Customer) };
    },
  },
  {
    name: "update_customer_glance",
    write: true,
    description:
      "Update a customer's At a glance card: current setup, needs and pain points, where things stand, and add contacts. Previous values are kept in history and can be undone. Jay's general notes are never changed.",
    inputSchema: obj({
      ...custRef,
      current_setup: str("e.g. internet provider and issues, phone system and its age, contract dates. Replaces the old text, so include what's still true."),
      pain_points: str("Needs and pain points. Replaces the old text, so include what's still true."),
      standing: str("Where things stand, e.g. 'Proposal sent 12/1, follow up in January'."),
      add_contacts: {
        type: "array",
        description: "People to add. Someone already on file (same name) is updated with any new phone, email or role, not duplicated.",
        items: obj({ name: str("Name"), role: str("Role"), phone: str("Phone"), email: str("Email"), main: { type: "boolean", description: "Make this the main contact." } }, ["name"]),
      },
    }),
    async run(a) {
      const c = await findCustomer(a);
      const next: Customer = { ...c };
      if (typeof a.current_setup === "string") next.setup = s(a.current_setup);
      if (typeof a.pain_points === "string") next.painPoints = s(a.pain_points);
      if (typeof a.standing === "string") next.standing = s(a.standing);
      if (Array.isArray(a.add_contacts)) {
        const list = customerContacts(c).map((p) => ({ ...p, id: p.id === "main" ? uid() : p.id }));
        for (const raw of a.add_contacts as Json[]) {
          const name = s(raw.name);
          if (!name) continue;
          const found = list.find((p) => norm(p.name) === norm(name));
          const target = found || { id: uid(), name };
          if (s(raw.role)) target.role = s(raw.role);
          if (s(raw.phone)) target.phone = s(raw.phone);
          if (s(raw.email)) target.email = s(raw.email);
          if (raw.main === true) {
            list.forEach((p) => (p.main = false));
            target.main = true;
          }
          if (!found) list.push(target);
        }
        if (list.length && !list.some((p) => p.main)) list[0].main = true;
        next.contacts = list;
        const main = list.find((p) => p.main);
        if (main) Object.assign(next, { contact: main.name, phone: main.phone || "", email: main.email || "" });
      }
      const [saved] = await write([{ collection: "customers", record: next }]);
      return { updated: true, customer: customerSummary(saved as Customer), contacts: customerContacts(saved as Customer) };
    },
  },
  {
    name: "add_meeting_recap",
    write: true,
    description:
      "File a meeting recap in the customer's History. Use the standard layout: a one or two line summary, who was there, what was learned, and next steps. Each next step becomes an action item unless create_action_items is false.",
    inputSchema: obj(
      {
        ...custRef,
        date: str("Meeting date, like 2026-12-01. Defaults to today."),
        summary: str("One or two lines."),
        who_was_there: str("Names and roles."),
        what_we_learned: str("Setup, pain points, interest, anything useful."),
        next_steps: { type: "array", items: { type: "string" }, description: "Each follow-up, one per item." },
        next_step_due_dates: { type: "array", items: { type: "string" }, description: "Optional due date for each next step, in the same order." },
        create_action_items: { type: "boolean", description: "Default true." },
      },
      ["summary"],
    ),
    async run(a) {
      const c = await findCustomer(a);
      const date = a.date ? requireDate(a.date, "date") : todayIn();
      const steps = Array.isArray(a.next_steps) ? (a.next_steps as unknown[]).map(s).filter(Boolean) : [];
      const dues = Array.isArray(a.next_step_due_dates) ? (a.next_step_due_dates as unknown[]) : [];
      const note: Note = {
        id: uid(),
        updatedAt: 0,
        customerId: c.id,
        date,
        type: "recap",
        author: "Copilot",
        summary: s(a.summary),
        attendees: s(a.who_was_there),
        learned: s(a.what_we_learned),
        nextSteps: steps,
      };
      const changes: { collection: Collection; record: BaseRecord }[] = [{ collection: "notes", record: note }];
      if (a.create_action_items !== false) {
        steps.forEach((desc, i) =>
          changes.push({
            collection: "actions",
            record: { id: uid(), updatedAt: 0, business: c.name, desc, priority: "Medium", status: "Open", due: isDate(dues[i]) ? dues[i] : "", notes: `From meeting recap ${date}`, customerId: c.id, completed: "", noteId: note.id } as Action,
          }),
        );
      }
      const saved = await write(changes);
      return { filed: true, recap_id: note.id, action_items_created: saved.length - 1 };
    },
  },
  {
    name: "add_note",
    write: true,
    description: "Add a short dated note to a customer's History (for things that aren't a full meeting recap).",
    inputSchema: obj({ ...custRef, date: str("Defaults to today."), text: str("The note.") }, ["text"]),
    async run(a) {
      const c = await findCustomer(a);
      const text = s(a.text);
      if (!text) throw new ToolError("text is required.");
      const note: Note = { id: uid(), updatedAt: 0, customerId: c.id, date: a.date ? requireDate(a.date, "date") : todayIn(), type: "note", author: "Copilot", summary: text.split("\n")[0].slice(0, 140), body: text };
      await write([{ collection: "notes", record: note }]);
      return { added: true, note_id: note.id };
    },
  },
  {
    name: "add_action_item",
    write: true,
    description: "Add a follow-up action item, optionally tied to a customer.",
    inputSchema: obj(
      {
        ...custRef,
        description: str("What needs doing."),
        priority: { type: "string", enum: [...PRIORITIES] },
        due: str("Due date, like 2026-12-05."),
        notes: str("Extra detail."),
      },
      ["description"],
    ),
    async run(a) {
      const c = a.customer_id || a.customer_name ? await findCustomer(a) : null;
      const desc = s(a.description);
      if (!desc) throw new ToolError("description is required.");
      const act: Action = {
        id: uid(),
        updatedAt: 0,
        business: c?.name || "",
        desc,
        priority: PRIORITIES.includes(a.priority as never) ? (a.priority as string) : "Medium",
        status: "Open",
        due: a.due ? requireDate(a.due, "due") : "",
        notes: s(a.notes),
        customerId: c?.id ?? null,
        completed: "",
      };
      const [saved] = await write([{ collection: "actions", record: act }]);
      return { added: true, action_item: actionShape(saved as Action) };
    },
  },
  {
    name: "update_action_item",
    write: true,
    description: "Change an action item's status (Open, In Progress, Done), due date or priority, or add to its notes. Its description and Jay's notes are kept.",
    inputSchema: obj(
      {
        action_id: str("From list_action_items."),
        status: { type: "string", enum: [...ACT_STATUSES] },
        due: str("New due date."),
        priority: { type: "string", enum: [...PRIORITIES] },
        add_to_notes: str("Text added after the existing notes."),
      },
      ["action_id"],
    ),
    async run(a) {
      const act = (await getRecord("actions", s(a.action_id))) as Action | null;
      if (!act || act.deleted) throw new ToolError("No action item with that id.");
      const next: Action = { ...act };
      if (ACT_STATUSES.includes(a.status as never)) {
        next.status = a.status as string;
        next.completed = next.status === "Done" ? act.completed || todayIn() : "";
      }
      if (a.due) next.due = requireDate(a.due, "due");
      if (PRIORITIES.includes(a.priority as never)) next.priority = a.priority as string;
      if (s(a.add_to_notes)) next.notes = [act.notes, `${s(a.add_to_notes)} (Copilot, ${todayIn()})`].filter(Boolean).join("\n");
      const [saved] = await write([{ collection: "actions", record: next }]);
      return { updated: true, action_item: actionShape(saved as Action) };
    },
  },
  {
    name: "plan_stop",
    write: true,
    description: "Put a customer on the plan for a day (today or later). Goes at the end of the day's route unless a position is given.",
    inputSchema: obj(
      {
        ...custRef,
        date: str("The day, like 2026-12-01."),
        time: str("Optional time, 24-hour like 14:30."),
        activity: { type: "string", enum: [...ACTIVITIES] },
        notes: str("Optional note for the stop."),
        position: { type: "integer", minimum: 1, description: "1 = first stop of the day." },
        priority: { type: "boolean", description: "Mark as a priority stop." },
      },
      ["date"],
    ),
    async run(a) {
      const c = await findCustomer(a);
      const date = requireDate(a.date, "date");
      notPast(date);
      if (a.time && !isTime(a.time)) throw new ToolError("time must look like 09:30 or 14:00.");
      const data = await all();
      const day = sortByRoute(data.stops.filter((x) => x.date === date && !isEvent(x)));
      const already = day.find((x) => x.customerId === c.id);
      if (already) return { added: false, reason: "That customer is already on this day.", stop: stopShape(already, day.indexOf(already) + 1) };
      const st: Stop = {
        id: uid(),
        updatedAt: 0,
        date,
        time: isTime(a.time) ? a.time : "",
        business: c.name,
        address: c.address || "",
        activity: ACTIVITIES.includes(a.activity as never) ? (a.activity as string) : "Visit",
        status: "Planned",
        notes: s(a.notes),
        unplanned: false,
        customerId: c.id,
        priority: a.priority === true,
        ord: day.length,
      };
      const ordered = typeof a.position === "number" ? moveTo([...day, st], st.id, a.position - 1) : [...day, st];
      const changes: { collection: Collection; record: BaseRecord }[] = ordChanges(ordered).map(({ id, ord }) => ({ collection: "stops", record: { ...(ordered.find((x) => x.id === id) as Stop), ord } }));
      if (!changes.some((x) => x.record.id === st.id)) changes.push({ collection: "stops", record: st });
      await write(changes);
      return { added: true, stop_id: st.id, position: ordered.findIndex((x) => x.id === st.id) + 1, day_order: ordered.map((x) => x.business) };
    },
  },
  {
    name: "move_stop",
    write: true,
    description: "Move a planned stop to another day, change its time, or change its position in the day's route. Only today and future days.",
    inputSchema: obj({ stop_id: str("From get_day_plan."), date: str("New day."), time: str("New time, 24-hour, or empty to clear."), position: { type: "integer", minimum: 1 } }, ["stop_id"]),
    async run(a) {
      const st = (await getRecord("stops", s(a.stop_id))) as Stop | null;
      if (!st || st.deleted || isEvent(st)) throw new ToolError("No business stop with that id.");
      notPast(st.date);
      const date = a.date ? requireDate(a.date, "date") : st.date;
      notPast(date);
      if (a.time !== undefined && a.time !== "" && !isTime(a.time)) throw new ToolError("time must look like 09:30 or 14:00.");
      const data = await all();
      const moved: Stop = { ...st, date, ...(a.time !== undefined ? { time: isTime(a.time) ? a.time : "" } : {}) };
      const day = sortByRoute(data.stops.filter((x) => x.date === date && !isEvent(x) && x.id !== st.id));
      let ordered = [...day, moved];
      if (typeof a.position === "number") ordered = moveTo(ordered, moved.id, a.position - 1);
      const changes = ordered
        .map((x, i) => ({ x, i }))
        .filter(({ x, i }) => x.id === moved.id || x.ord !== i)
        .map(({ x, i }) => ({ collection: "stops" as const, record: { ...x, ord: i } as BaseRecord }));
      // Close the gap on the old day.
      if (date !== st.date) {
        const old = sortByRoute(data.stops.filter((x) => x.date === st.date && !isEvent(x) && x.id !== st.id));
        ordChanges(old).forEach(({ id, ord }) => changes.push({ collection: "stops", record: { ...(old.find((x) => x.id === id) as Stop), ord } }));
      }
      await write(changes);
      return { moved: true, date, day_order: ordered.map((x) => x.business) };
    },
  },
  {
    name: "reorder_day",
    write: true,
    description: "Set the route order for a day (today or later). Give every stop_id in the order to visit them; any left out go at the end.",
    inputSchema: obj({ date: str("The day."), stop_ids_in_order: { type: "array", items: { type: "string" } } }, ["date", "stop_ids_in_order"]),
    async run(a) {
      const date = requireDate(a.date, "date");
      notPast(date);
      const data = await all();
      const day = sortByRoute(data.stops.filter((x) => x.date === date && !isEvent(x)));
      const ids = Array.isArray(a.stop_ids_in_order) ? (a.stop_ids_in_order as unknown[]).map(s) : [];
      const ordered = applyOrder(day, ids);
      const changes = ordChanges(ordered).map(({ id, ord }) => ({ collection: "stops" as const, record: { ...(ordered.find((x) => x.id === id) as Stop), ord } }));
      if (changes.length) await write(changes);
      return { reordered: changes.length > 0, day_order: ordered.map((x, i) => `${i + 1}. ${x.business}`) };
    },
  },
  {
    name: "optimize_day_route",
    write: true,
    description: "Put a day's stops (today or later) in the best driving order using Google Maps. Stops already visited or with no address stay where they are. Set apply to false to just see the suggested order.",
    inputSchema: obj({ date: str("The day."), apply: { type: "boolean", description: "Default true." } }, ["date"]),
    async run(a) {
      const date = requireDate(a.date, "date");
      notPast(date);
      const data = await all();
      const day = sortByRoute(data.stops.filter((x) => x.date === date && !isEvent(x)));
      const addr = (x: Stop) => x.address || data.customers.find((c) => c.id === x.customerId)?.address || "";
      const moving = day.filter((x) => x.status !== "Done" && addr(x));
      const cfg = data.settings.find((x) => x.id === "main");
      const result = await optimizeRoute({ stops: moving.map((x) => ({ id: x.id, address: addr(x) })), start: cfg?.startAddress, end: cfg?.endAddress });
      if (!result.ok) throw new ToolError(result.error);
      const best = applyOrder(moving, result.orderedIds);
      let k = 0;
      const ordered = day.map((x) => (moving.some((m) => m.id === x.id) ? best[k++] : x));
      if (a.apply !== false) {
        const changes = ordChanges(ordered).map(({ id, ord }) => ({ collection: "stops" as const, record: { ...(ordered.find((x) => x.id === id) as Stop), ord } }));
        if (changes.length) await write(changes);
      }
      return {
        applied: a.apply !== false,
        day_order: ordered.map((x, i) => `${i + 1}. ${x.business}`),
        miles: result.meters ? Math.round(result.meters / 1609) : null,
        driving_minutes: result.seconds ? Math.round(result.seconds / 60) : null,
      };
    },
  },
  {
    name: "set_day_title",
    write: true,
    description: "Set a day's title, like the territory or focus ('Lewistown', 'Office day').",
    inputSchema: obj({ date: str("The day."), title: str("The title.") }, ["date", "title"]),
    async run(a) {
      const date = requireDate(a.date, "date");
      const days = (await listRecords("days")) as Day[];
      const existing = days.find((d) => d.date === date);
      await write([{ collection: "days", record: { ...(existing || { id: uid(), updatedAt: 0, date }), title: s(a.title) } as Day }]);
      return { saved: true };
    },
  },
];

export function toolList(canWrite: boolean) {
  return TOOLS.filter((t) => canWrite || !t.write).map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: t.inputSchema,
    annotations: { readOnlyHint: !t.write, destructiveHint: false },
  }));
}

export async function callTool(name: string, args: Json, canWrite: boolean) {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new ToolError(`Unknown tool ${name}.`);
  if (tool.write && !canWrite) throw new ToolError("This key can only look things up.");
  return tool.run(args || {});
}
