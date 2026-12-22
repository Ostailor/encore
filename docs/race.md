# 100 buyers, one seat

**Exactly one buyer secured the seat in every run.** Three consecutive local runs used PostgreSQL 17.11 on Apple silicon, Node.js 24.22.1 and an isolated database per run. Each buyer requested the same seat, Pit Left A1 at Kai Mercer.

| Run | Concurrent database sessions waiting | Successful purchases | Seat conflicts | Hold rows | Issued tickets | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 1 | 99 | 1 | 1 | 74 ms |
| 2 | 100 | 1 | 99 | 1 | 1 | 75 ms |
| 3 | 100 | 1 | 99 | 1 | 1 | 83 ms |

## Reproduce

After [local setup](../README.md), run `npm run race`. The [test](../scripts/race.ts) requires a local PostgreSQL user with database creation privileges and space for 102 simultaneous connections. The included Compose configuration allows 160. The test creates a temporary database, applies the migration, seeds the catalog, then drops that database on exit.

Each buyer has a unique user ID and idempotency key. A coordinator takes a row lock on the event before launching the buyers. An independent connection checks `pg_stat_activity` until all 100 buyer sessions are waiting for locks. The test fails if they never reach that point. The coordinator then releases the row and each successful reservation proceeds to fulfillment.

Time runs from releasing the lock through the final buyer result. It measures the [inventory functions](../db/index.ts) locally and excludes setup, HTTP, Redis admission, Stripe and browser rendering. Each run checks the stored row counts and rejects unexpected errors, including connection failures.

## Why one seat stays one seat

A writer locks the event row before checking current reservations, sold seats or changes to the layout. Under PostgreSQL's Read Committed isolation, queries after the lock acquisition see prior commits. The first writer reserves the entire cart in one transaction. Subsequent writers see that hold or the resulting sale. A unique index on the event and seat identity also prevents duplicate tickets if another code path attempts an insert.

Writes to the same event serialize, even for disjoint seats. Different events can proceed concurrently. The short transactions keep payment requests outside the lock. Expiry checks use database time. A customer can hold up to six seats for five minutes per event.

The test also retries the winning purchase ten times, attempts ten concurrent check-ins on the same ticket and verifies exactly one succeeds. Additional assertions cover a partially unavailable cart, incorrect payment amounts, late fulfillment and layout edits affecting reserved or sold seats.
