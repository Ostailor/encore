# Encore

[![Verify](https://github.com/Ostailor/encore/actions/workflows/ci.yml/badge.svg)](https://github.com/Ostailor/encore/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](db)

A real-time ticketing platform that takes a fan from discovering a show to scanning a QR pass at the door.

**100 buyers competed for one seat. One got a ticket. The other 99 received a seat conflict.** The same result held across three consecutive runs with 100 simultaneous PostgreSQL sessions.

[See the race](#100-buyers-one-seat) · [Explore the architecture](#architecture) · [Run locally](#run-locally) · [Review the test code](scripts/race.ts)

![Encore discovery page with Kai Mercer featured above the New York event catalog](docs/screenshots/desktop.png)

## From the seat map to the door

Pick a section and zoom in. A five-minute hold gives you time to check out. Other buyers see the seats become unavailable, and the wallet receives a separate QR pass for each seat.

![Interactive SVG seating plan with two adjacent Pit Center seats selected and a $378 total](docs/screenshots/seats.png)

| Discover | Wait for admission | Present a ticket |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile.png" width="265" alt="Mobile discovery with category filters"> | <img src="docs/screenshots/queue.png" width="265" alt="First in line for Pulse Festival"> | <img src="docs/screenshots/mobwallet.png" width="265" alt="Pulse Festival digital pass and QR code"> |

<details>
<summary><strong>See checkout, organizer analytics, venue editing and check-in</strong></summary>

### Checkout

The server calculates the price from the venue layout. Reopening the show in the same browser restores the hold and its original deadline.

![Order summary, countdown timer and Stripe sandbox checkout](docs/screenshots/hold.png)

### Organizer overview

Revenue uses the price saved at purchase. Attendance comes from successful ticket scans. The demo includes sample orders and check-ins for nine events.

![Revenue, ticket counts, attendance, top events and seat utilization](docs/screenshots/organizer.png)

### Venue builder

Drag sections or use the arrow keys. The server rejects overlaps, edits during active holds, and changes that would remove or relabel a sold seat.

![Drag-and-drop venue editor with a selected section and editable pricing](docs/screenshots/builder.png)

### Check-in

Scan with a camera, upload a QR image, or paste a ticket ID. A conditional database update admits the ticket once, even when two scanners submit it simultaneously.

![Successful check-in for Pit Center, row A, seat 5](docs/screenshots/checkin.png)

</details>

## 100 buyers, one seat

The [race harness](scripts/race.ts) creates a disposable database and locks the event row. It launches 100 independent buyers through the same [Drizzle reservation and fulfillment functions](db/index.ts) used by the app. Before releasing the lock, a separate connection checks `pg_stat_activity` to confirm all 100 sessions are actually waiting.

| Run | Simultaneous waiters | Successful purchases | Conflicts | Tickets in database | Elapsed |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 100 | 1 | 99 | 1 | 74 ms |
| 2 | 100 | 1 | 99 | 1 | 75 ms |
| 3 | 100 | 1 | 99 | 1 | 83 ms |

Local PostgreSQL 17.11 on Apple silicon, Node.js 24.22.1. Timing starts at lock release and ends when every buyer settles. It excludes connection setup, HTTP, Redis, Stripe and rendering. [Full methodology and assertions](docs/race.md) · [Independent GitHub Actions run](https://github.com/Ostailor/encore/actions/runs/50934984016)

**Why it works.** Each writer locks the event row with `SELECT … FOR UPDATE`. The next statement checks the latest committed reservations and sales. The entire cart succeeds or fails together. A unique index on event and seat ID provides a second safeguard at ticket issuance.

**The tradeoff.** Two customers reserving different seats for the same event also serialize. Different events proceed independently. The design keeps the lock order simple and payment calls outside the transaction. For a larger venue, the next experiment would be locking individual seat rows in a consistent order and measuring contention on mixed carts.

## Architecture

```mermaid
flowchart LR
    Fan["Fan browser"] -->|HTTPS| App["Next.js routes<br/>TypeScript"]
    Staff["Organizer and scanner"] -->|Staff session| App
    App -->|Admission and leases| Redis[("Redis")]
    App -->|Drizzle transactions| PG[("PostgreSQL")]
    PG -->|seat_updates| RT["Supabase Realtime"]
    RT -.->|Refresh event| Fan
    App -->|Checkout Session| Pay["Stripe sandbox"]
    Pay -->|Signed webhook| App
```

| Concern | Implementation |
| --- | --- |
| [Waiting room](lib/queue.ts) | A Redis Lua script orders arrivals, expires abandoned entries and grants renewable admission leases. The API checks admission before reading or reserving high-demand inventory. |
| [Seat availability](lib/live.ts) | Supabase publishes an event ID and timestamp. Clients refetch a consistent snapshot with their own hold state. Polling covers missed messages, expiry and plain PostgreSQL setups. |
| [Reservations](db/index.ts) | Database time controls expiry. A buyer can hold up to six seats per event. An idempotency key binds a retry to the original cart. |
| [Payments](lib/payment.ts) | One Stripe Checkout Session per hold key. The [webhook](app/api/webhook/route.ts) verifies the raw payload signature and checks paid status, currency and amount. A late payment triggers an idempotent refund request. |
| [Access control](app/api/%5Baction%5D/route.ts) | Signed HTTP-only cookies bind orders to a browser. Outside demo mode, the server requires organizer access for analytics, layout changes and check-in. |

### What happens when two buyers click Reserve?

```mermaid
sequenceDiagram
    actor A as Buyer A
    actor B as Buyer B
    participant API as Encore
    participant DB as PostgreSQL
    participant S as Stripe
    A->>API: Reserve A5
    B->>API: Reserve A5
    API->>DB: A locks event and checks A5
    API->>DB: B waits for the event lock
    DB-->>API: Commit A's hold and notify subscribers
    API-->>A: Hold ID and five-minute deadline
    DB-->>API: B sees the committed hold
    API-->>B: 409 Seat unavailable
    A->>S: Complete hosted Checkout
    S->>API: Signed payment event
    API->>DB: Lock event and validate hold
    alt Active and paid
        DB-->>API: Commit ticket and mark hold paid
        A->>API: Read wallet
        API-->>A: QR ticket for A5
    else Already fulfilled
        DB-->>API: Return the original ticket
    else Expired or released
        API->>S: Request refund with a stable key
    end
```

## Run locally

Use Node.js 24, npm and Docker Compose. The default setup runs without cloud accounts or payment keys.

```sh
git clone https://github.com/Ostailor/encore.git
cd encore
npm ci
cp .env.example .env.local
echo "SESSION_SECRET=$(openssl rand -hex 32)" >> .env.local
docker compose up -d --wait
npm run db:setup
npm run dev
```

Open [localhost:3111](http://localhost:3111). The setup script is safe to rerun and preserves existing sales and layouts. Use `docker compose down` to stop the local services.

### A two-minute demo

1. Open **Kai Mercer** in two different browser profiles. Select the same seat in both. Reserve it in one and watch the other map update.
2. Confirm the demo order. Under **My tickets**, choose **Save QR**.
3. Open **Organizer → Check-in**, choose Kai Mercer and upload the PNG twice. The second scan is rejected. Check the attendance count in **Overview**.
4. In **Venue builder**, move a section and publish it. Reopen the event to see the updated seating plan.
5. Open **Pulse Festival** to enter the waiting room. Set `QUEUE_CAPACITY=1` and restart the app to see a second browser wait behind the first.

### Verification

```sh
npm run build
npm run check
npm run verify
npm run race
```

[GitHub Actions](.github/workflows/ci.yml) runs these checks on pushes and pull requests. The [API suite](scripts/verify.ts) starts a production server on port 3156, exercises two buyers and an organizer, and submits concurrent, signed webhook fixtures. Both database tests require local database creation privileges. The race needs room for 102 connections, so Compose sets the limit to 160.

### Connect the external services

<details>
<summary><strong>Supabase Realtime</strong></summary>

Use an isolated Supabase project or local stack. Set `DATABASE_URL` to its PostgreSQL connection string, `NEXT_PUBLIC_SUPABASE_URL` to its API URL and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to its publishable key. Run `npm run db:setup`, restart Next.js and run `npm run verify:realtime`.

The [migration](db/20261222001258_inventory.sql) keeps inventory in the private `encore` schema. Only the change signal is published to anonymous subscribers through a read-only policy. The [subscription test](scripts/realtime.ts) temporarily holds and releases a seat and checks the payload fields.

</details>

<details>
<summary><strong>Stripe sandbox and webhook delivery</strong></summary>

Use a dedicated sandbox. Set `STRIPE_SECRET_KEY` to a restricted test key that can create Checkout Sessions and refunds. Forward sandbox events with the Stripe CLI.

```sh
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to localhost:3111/api/webhook
```

Put the listener signing secret in `STRIPE_WEBHOOK_SECRET`. Keep the listener running, confirm `APP_URL` matches the browser origin and restart Next.js. A sandbox key takes precedence over demo checkout. Use a [Stripe test card](https://docs.stripe.com/testing) and return to the wallet. Ticket issuance depends on the verified webhook, so closing the browser after payment does not prevent fulfillment.

</details>

## Scope

Encore is a portfolio project. The [catalog](lib/shows.ts), [generated artwork](docs/artwork.md), locations, sales and attendance illustrate a fictional schedule. **Keep demo mode local.** It gives every visitor organizer access and simulates payment when Stripe is unconfigured. Setting `DEMO_MODE=false` requires an `ORGANIZER_PASSWORD` for staff and sandbox credentials for checkout. Wallets use a 30-day browser session. Clearing cookies loses access to that wallet.

The project uses a single organizer role and static, single-use QR credentials. A public ticketing service would also need account recovery, event-specific staff permissions, payment reconciliation and operational monitoring.
