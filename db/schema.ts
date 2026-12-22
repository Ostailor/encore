import {
  pgSchema,
  pgTable,
  text,
  uuid,
  timestamp,
  boolean,
  integer,
  jsonb,
} from "drizzle-orm/pg-core";
import type { Block, Seat } from "../lib/types";
import { sql } from "drizzle-orm";

const schema = pgSchema("encore");
export const events = schema.table("events", {
  id: text().primaryKey(),
  blocks: jsonb().$type<Block[]>().notNull(),
});
export const holds = schema.table("holds", {
  id: uuid().defaultRandom().primaryKey(),
  eventId: text("event_id").notNull(),
  owner: text().notNull(),
  key: text("request_key").notNull(),
  seats: text("seat_ids").array().notNull(),
  total: integer().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true })
    .default(sql`clock_timestamp() + interval '5 minutes'`)
    .notNull(),
  status: text()
    .$type<"held" | "released" | "paid">()
    .default("held")
    .notNull(),
});
export const sales = schema.table("tickets", {
  id: uuid().defaultRandom().primaryKey(),
  eventId: text("event_id").notNull(),
  owner: text().notNull(),
  holdId: uuid("hold_id"),
  seat: jsonb().$type<Seat>().notNull(),
  checkedIn: boolean("checked_in").default(false).notNull(),
  purchasedAt: timestamp("purchased_at", { withTimezone: true })
    .default(sql`statement_timestamp()`)
    .notNull(),
});
export const updates = pgTable("seat_updates", {
  eventId: text("event_id").primaryKey(),
  changed: timestamp({ withTimezone: true })
    .default(sql`clock_timestamp()`)
    .notNull(),
});
