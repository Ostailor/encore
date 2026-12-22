export type Block = {
  id: string;
  name: string;
  x: number;
  y: number;
  rows: number;
  cols: number;
  price: number;
};
export type Show = {
  published?: boolean;
  owned?: boolean;
  channel?: string;
  id: string;
  title: string;
  subtitle: string;
  venue: string;
  city: string;
  date: string;
  category: string;
  image: string;
  price: number;
  demand: boolean;
};
export type Seat = {
  id: string;
  section: string;
  row: string;
  number: number;
  price: number;
  x: number;
  y: number;
  status: "available" | "held" | "sold" | "mine";
};
export type Hold = {
  id: string;
  eventId: string;
  seats: string[];
  expiresAt: string;
  total: number;
};
export type Ticket = {
  show?: Show;
  holdId?: string;
  id: string;
  eventId: string;
  seat: Seat;
  checkedIn: boolean;
  purchasedAt: string;
};
export type Stats = {
  eventId: string;
  sold: number;
  capacity: number;
  revenue: number;
  checkedIn: number;
  held: number;
  blocks: Block[];
};
export type Listing = {
  price: number;
  capacity: number;
  available: number;
  tiers: { price: number; available: number }[];
  expiresAt?: string;
};

export type Guest = {
  id: string;
  order: string;
  seat: Seat;
  purchasedAt: string;
  checkedIn: boolean;
};
export type Activity = {
  id: string;
  kind: "held" | "released" | "expired" | "sold" | "checked_in" | "cancelled";
  at: string;
  seats: string[];
  amount: number;
  order: string;
};
