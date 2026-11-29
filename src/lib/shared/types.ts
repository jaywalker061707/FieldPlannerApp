/**
 * The records the planner keeps. These are the same shapes the old
 * single-file app saved, so moving the data over never reshapes anything.
 * New fields are optional, so an old record is always still valid.
 */
export const COLLECTIONS = ["customers", "stops", "actions", "days", "notes", "settings"] as const;
export type Collection = (typeof COLLECTIONS)[number];

export function isCollection(value: unknown): value is Collection {
  return typeof value === "string" && (COLLECTIONS as readonly string[]).includes(value);
}

export type BaseRecord = {
  id: string;
  updatedAt: number;
  deleted?: boolean;
  /** Who made the last change: "jay" or "copilot". */
  by?: string;
  [key: string]: unknown;
};

export type Contact = {
  id: string;
  name: string;
  role?: string;
  phone?: string;
  email?: string;
  main?: boolean;
};

export type FileRef = {
  id: string;
  name: string;
  path?: string;
  ext: string;
  size?: number;
  addedAt?: number;
  legacy?: boolean;
};

export type Customer = BaseRecord & {
  name: string;
  account?: string;
  address?: string;
  /** Main contact, as the old app stored it. */
  contact?: string;
  phone?: string;
  email?: string;
  billLink?: string;
  billFile?: string;
  lastVisit?: string;
  /** "General notes" on the At a glance card. */
  notes?: string;
  files?: FileRef[];
  town?: string;
  /** At a glance card (new). */
  contacts?: Contact[];
  setup?: string;
  painPoints?: string;
  standing?: string;
};

export const DAY_STATUSES = ["Planned", "Done", "Missed", "Rescheduled"] as const;
export const ACT_STATUSES = ["Open", "In Progress", "Done"] as const;
export const PRIORITIES = ["High", "Medium", "Low"] as const;
export const ACTIVITIES = [
  "Visit",
  "Cold Call",
  "Door Knocking",
  "Follow-Up",
  "Send Proposal",
  "Delivery",
  "Drive Time",
  "Lunch",
  "Admin",
] as const;

export type Stop = BaseRecord & {
  kind?: "event";
  date: string;
  time?: string;
  activity?: string;
  notes?: string;
  business?: string;
  address?: string;
  status?: string;
  unplanned?: boolean;
  customerId?: string | null;
  ord?: number;
  priority?: boolean;
};

export type Action = BaseRecord & {
  business?: string;
  desc: string;
  priority?: string;
  status?: string;
  due?: string;
  notes?: string;
  customerId?: string | null;
  completed?: string;
  /** Set when an action item came from a recap's next steps. */
  noteId?: string;
};

export type Day = BaseRecord & { date: string; title?: string };

/** A History entry that isn't a stop: a meeting recap or a plain note (new). */
export type Note = BaseRecord & {
  customerId: string;
  date: string;
  type: "recap" | "note";
  author: "Jay" | "Copilot";
  summary: string;
  attendees?: string;
  learned?: string;
  nextSteps?: string[];
  body?: string;
  stopId?: string;
};

/** One record, id "main": app-wide settings that sync between devices. */
export type Settings = BaseRecord & {
  /** Where route ordering starts (home or office). Empty = start at the first stop. */
  startAddress?: string;
  /** Where the day ends. Empty = back to the start. */
  endAddress?: string;
};

export type Db = {
  customers: Customer[];
  stops: Stop[];
  actions: Action[];
  days: Day[];
  notes: Note[];
  settings: Settings[];
};

export function blankDb(): Db {
  return { customers: [], stops: [], actions: [], days: [], notes: [], settings: [] };
}
