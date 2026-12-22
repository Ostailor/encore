# 100 buyers, one seat

**One buyer secured A1 in every run. A separate buyer purchased A3 while all 100 contenders were still waiting for A1.**

Three consecutive local runs used PostgreSQL 17.11 on Apple silicon, Node.js 24.22.1 and an isolated database per run. Both seats were in Pit Left at the same Kai Mercer show. Counts and timings below cover A1 only.

| Run | Database sessions waiting | Successful purchases | Seat conflicts | Hold rows | Issued tickets | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 1 | 99 | 1 | 1 | 64 ms |
| 2 | 100 | 1 | 99 | 1 | 1 | 67 ms |
| 3 | 100 | 1 | 99 | 1 | 1 | 63 ms |

## Reproduce

After [local setup](../README.md), run `npm run race`. The [test](../scripts/race.ts) requires a local PostgreSQL user with database creation privileges and space for 103 simultaneous connections. The included Compose configuration allows 160. The test creates a temporary database, applies the migration, seeds the catalog, then drops that database on exit.

1. A coordinator takes the transaction advisory lock for A1 before launching 100 buyers with distinct IDs and idempotency keys.
2. An independent connection checks `pg_stat_activity` until 100 buyer sessions are waiting on advisory locks. The test fails if they never reach that point.
3. A 101st buyer reserves and purchases A3. The observer verifies that all 100 A1 buyers are still waiting after the purchase commits.
4. The coordinator releases A1. Each buyer attempts to reserve the seat and fulfill the resulting order. The test checks the persisted row counts and rejects unexpected errors, including connection failures.

Timing starts when the coordinator releases A1 and ends when all 100 attempts settle. It measures the [inventory functions](../db/index.ts) locally and excludes setup, the A3 purchase, HTTP, Redis admission, Stripe and browser rendering.

## What prevents double booking?

Each cart transaction takes a shared lock on the event layout. The organizer needs an exclusive lock to edit it. Buyers can proceed in parallel when their seats and identities differ.

The transaction takes advisory locks for the buyer and each seat within the event. It sorts the 64-bit lock IDs before acquiring them, so overlapping carts take common locks in the same order. A hash collision could add contention. Seat availability still uses the original seat IDs.

Under PostgreSQL's Read Committed isolation, queries after lock acquisition see preceding commits. The first buyer reserves the entire cart in one transaction. Later buyers see that hold or the resulting sale. A unique index on event and seat ID also prevents duplicate ticket issuance.

The last write updates a shared Realtime notification row per event. Simultaneous successful writes can briefly queue there. Payment requests stay outside the transaction. A customer can hold up to six seats for five minutes per event.

## Other checks

- Ten concurrent retries of the winning order return the same ticket.
- Only one of ten concurrent scans admits that ticket.
- A conflicting cart leaves its available seats untouched. Different carts from one buyer produce only one active hold.
- An incorrect payment amount fails. Fulfillment rechecks expiry after waiting for a seat lock. A reservation that expires during the wait issues no ticket.
- Layout edits cannot remove sold seats or change a venue during an active reservation.
