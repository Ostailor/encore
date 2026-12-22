export const scenarios = {
  hot: {
    name: "Last seat",
    description: "Every buyer asks for the same seat. Only one can win.",
    seats: 1,
  },
  overlap: {
    name: "Group carts",
    description:
      "Two-seat orders share a seat. Each cart must succeed or fail as a unit.",
    seats: 72,
  },
  sellout: {
    name: "Sellout",
    description:
      "Buyers spread across 96 seats. Every seat must sell exactly once.",
    seats: 96,
  },
};
export type Scenario = keyof typeof scenarios;
export type Outcome = {
  buyer: number;
  ms: number;
  seats: string[];
  result: "won" | "conflict" | "error";
};
export type Proof = {
  tickets: number;
  duplicates: number;
  orders: number;
  partial: number;
  expected: number;
  elapsed: number;
  verified: boolean;
  pool: number;
};
export type Frame = { batch: Outcome[]; proof?: Proof; error?: string };
