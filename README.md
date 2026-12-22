# Encore

**[Open the live demo ↗](https://encore-ostailor.vercel.app/)** · [Take the tour](https://encore-ostailor.vercel.app/?tour=1) · **[Publish a show](https://encore-ostailor.vercel.app/?create=1)** · [Try Race Lab](https://encore-ostailor.vercel.app/#lab) · [Explore the organizer dashboard](https://encore-ostailor.vercel.app/#organizer)

No sign-up, installation or payment details required. Publish a show, open the guest window and try to reserve the same seat twice. Or [race 1,000 buyers](https://encore-ostailor.vercel.app/#lab) for the last seat.

[![Verify](https://github.com/Ostailor/encore/actions/workflows/ci.yml/badge.svg)](https://github.com/Ostailor/encore/actions/workflows/ci.yml)
[![Next.js](https://img.shields.io/badge/Next.js-16-111111?logo=nextdotjs)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](tsconfig.json)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)](db)

A full-stack ticketing platform with interactive seating, a simulated view from each seat, a digital wallet and a live concurrency lab.

**1,000 buyers. One seat. One ticket issued.** In a separate 288-seat sellout, replacing the event-wide write lock with ordered buyer and seat locks cut median completion time by **41.7%** on the local test machine.

[Run locally](#run-locally) · [Try the box office](#run-your-own-box-office) · [See the benchmarks](#how-encore-handles-a-sellout) · [Explore the architecture](#architecture) · [Inspect the test harness](scripts/load.ts)

![Encore discovery page with Kai Mercer and the New York event calendar](docs/screenshots/discover.jpg)

## Run your own box office

1. [Create a show](https://encore-ostailor.vercel.app/?create=1) with the prefilled details or choose a cover, venue, price and seat count. **Publish event** opens the organizer dashboard. The link is unlisted.
2. Select **Open guest window**. Back in the organizer, choose **Buy tickets**. Both windows can select the same seat. Reserve it in one and the other window loses its selection.
3. Confirm the demo order in the winning window. Open the host dashboard to see revenue, attendance and the guest list. **View history** shows what happened to each order.
4. Check in a guest, or cancel an unused pass from **My tickets** and sell the seat again. A checked-in pass cannot be cancelled. A cancelled QR code cannot admit the next buyer.

In this live test the guest paid a simulated $90 for A1 and A2, cancelled A1 and used A2 for entry. The order history, $45 net sales total and one admission all agree. A1 is back on sale.

![Live ticket orders, reservations and guest check-in for an unlisted event](docs/screenshots/box-office.jpg)

<details>
<summary><strong>See the creator and guest window</strong></summary>

| Publish a show | Reserve seats as a guest |
| :---: | :---: |
| <img src="docs/screenshots/create-event.jpg" width="330" alt="An editable show with its ticket preview"> | <img src="docs/screenshots/guest-window.jpg" width="500" alt="Guest holding two studio seats in the same show"> |

</details>

The [publishing service](db/programs.ts) saves the event and seating plan in one transaction. A signed browser session owns the event. Buyers can share its inventory without seeing guest identities or receiving host privileges. A second tab can act as an independent buyer on the same device. The [transaction journal](db/20261222045739_programs.sql) records changes alongside the inventory writes, and expiration is calculated from database time.

The [multi-session integration test](scripts/published.ts), part of `npm run load -- --smoke`, deliberately races a cancellation against admission. Both compete for the same ticket row. Exactly one succeeds. The suite also tests unauthorized access, purchase retries, resale and reconciliation between the journal and dashboard revenue.

## How Encore handles a sellout

The original design locked an entire event while reserving a seat. A fan in the balcony could hold up a purchase in the pit. The new design locks the buyer and the specific seats in the cart. A shared lock keeps the venue layout stable while disjoint purchases proceed in parallel.

### Measured over HTTP

The [load harness](scripts/load.ts) opens 1,000 independent HTTP sessions against a production Next.js build, using a shared pool of 12 PostgreSQL connections. It verifies that all reservation requests were in flight at once. Winners complete demo checkout. Each run checks the database against the original carts, including seat IDs, owners and prices.

| 1,000-buyer burst | Orders | Conflicts | Tickets | Earlier build | Seat locks | Less time |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Last seat | 1 | 999 | 1 | 591 ms | 478 ms | **19.1%** |
| Overlapping two-seat carts | 96 | 904 | 192 | 725 ms | 445 ms | **38.6%** |
| 288-seat sellout | 288 | 712 | 288 | 952 ms | 555 ms | **41.7%** |

Times are median burst duration across five paired runs per build. The complete ramp exercised **38,750 buyer journeys and 42,640 timed HTTP requests**. There were zero duplicate tickets and zero partial carts. In a separate check, 100 scanners submitted the same ticket and one admitted it.

The client, server and PostgreSQL ran on one Apple M4 Pro. These measurements include local HTTP, application queueing, database work and demo fulfillment. They exclude setup, network travel over the internet, Stripe latency and the Redis waiting room. They measure short bursts. Sustained production capacity is still an open question.

[Methodology, percentile tables and limitations](docs/load.md) · [Raw trials and timelines](docs/load.json) · [Earlier commit](https://github.com/Ostailor/encore/commit/05a08fb)

### Try it in Race lab

Choose **Last seat**, **Group carts** or **Sellout**. Each dot tracks a buyer. The server streams transaction outcomes, checks issued tickets and removes the temporary event. Replay the trace, scrub through completions, compare locking strategies or export the raw results.

![Live sellout with 1,000 buyer tasks, 96 purchases, 904 conflicts, latency distribution and before-and-after measurements](docs/screenshots/race-lab.jpg)

The [interactive lab](db/runs.ts) launches 100, 500 or 1,000 buyer tasks through the inventory service in one streaming request. Its sellout layout has 96 seats. The HTTP benchmark above uses separate clients and 288 seats. Both exercise the same reservation and fulfillment code.

### Proving an unrelated purchase can finish

The [database race](scripts/race.ts) holds the lock for A1 until PostgreSQL reports 100 waiting sessions. A 101st buyer purchases A3 **while all 100 are still blocked**. After A1 is released, one contender wins and 99 get a conflict. The test also covers expiry while waiting, overlapping carts, payment replay and duplicate scans. [Read the database results](docs/race.md).

## From the map to the door

The SVG map supports pan, zoom, keyboard navigation, price filters and automatic matching for one to six neighboring seats. The [seat finder tests](scripts/finder.ts) cover every occupancy pattern in a ten-seat row for each party size.

![Two adjacent Pit Center seats selected with a sightline to the stage](docs/screenshots/seat-map.jpg)

**Seat view** projects the stage and surrounding rows from the selected seat. Moving between sections changes the viewing angle and apparent distance. The [canvas renderer](components/SeatView.tsx) uses the organizer’s seating plan and estimated elevations. The view is illustrative.

![Simulated view from Balcony Center A4 with controls to look around](docs/screenshots/sightline.jpg)

| Discover | Reserve | Present a pass |
| :---: | :---: | :---: |
| <img src="docs/screenshots/phone.jpg" width="265" alt="Mobile catalog"> | <img src="docs/screenshots/checkout.jpg" width="265" alt="Five-minute hold and checkout"> | <img src="docs/screenshots/wallet.jpg" width="265" alt="A two-pass order in the mobile wallet"> |

<details>
<summary><strong>See the event calendar, pricing and check-in scanner</strong></summary>

| Calendar | Live prices | Successful check-in |
| :---: | :---: | :---: |
| <img src="docs/screenshots/agenda.jpg" width="260" alt="Events in date order"> | <img src="docs/screenshots/event.jpg" width="350" alt="Available tickets by price tier"> | <img src="docs/screenshots/checked.jpg" width="260" alt="A successful check-in and updated attendance"> |

Each pass has a separate QR code. A conditional update checks the event and admits the ticket only once. The scanner accepts camera input, an uploaded QR image or a ticket ID.

</details>

## Organizer tools

Select a metric to rank events by revenue, sales, attendance or remaining seats. Each event has a section-level breakdown. Gross revenue uses prices recorded at purchase, so editing a section’s price preserves historical revenue.

![Organizer dashboard with event ranking, ticket sales and attendance](docs/screenshots/overview.jpg)

<details>
<summary><strong>Explore the section heatmap and venue editor</strong></summary>

![Section performance and attendance for Luna Vale](docs/screenshots/sections.jpg)

Drag sections or use the arrow keys. The selected section has an explicit delete action, and draft edits support undo, redo and recovery in the same tab. The server rejects overlaps, publishing during active holds, and changes that remove or rename sold inventory.

![Selected section, delete action, undo history, venue and pricing editor](docs/screenshots/editor.jpg)

</details>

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
    API->>DB: A locks buyer and seat A5
    API->>DB: B waits for seat A5
    DB-->>API: Commit A's hold and notify subscribers
    API-->>A: Hold ID and five-minute deadline
    DB-->>API: B sees the committed hold
    API-->>B: 409 Seat unavailable
    A->>S: Complete hosted Checkout
    S->>API: Signed payment event
    API->>DB: Lock buyer and seats, then validate hold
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

1. Choose **Race lab → Sellout → Run live race**. Watch the result, then select **Replay**.
2. Open **Kai Mercer** in two different browser profiles. Use **Find seats** and **Seat view**. Select the same seat in both. Reserve it in one and watch the other map update.
3. Confirm the demo order. Under **My tickets**, choose **Save QR**.
4. Open **Organizer → Check-in**, choose Kai Mercer and upload the PNG twice. The second scan is rejected. Check the attendance count in **Overview**.
5. In **Venue builder**, move a section and publish it. Reopen the event to see the updated seating plan.
6. Open **Pulse Festival** to enter the waiting room. Set `QUEUE_CAPACITY=1` and restart the app to see a second browser wait behind the first.

### Verification

```sh
npm run build
npm run check
npm run verify
npm run race
npm run load -- --smoke
```

[GitHub Actions](.github/workflows/ci.yml) runs these checks on pushes and pull requests. The [API suite](scripts/verify.ts) starts a production server on port 3156, exercises two buyers and an organizer, and submits concurrent, signed webhook fixtures. The database tests require local database creation privileges. The race needs room for 103 connections, so Compose sets the limit to 160.

For the full 1,000-client run, use `npm run load`. See the [load test guide](docs/load.md#reproduce) for socket limits and the baseline comparison.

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

## Public demo

Vercel builds each push to [`main`](https://github.com/Ostailor/encore/tree/main) and publishes successful builds to [encore-ostailor.vercel.app](https://encore-ostailor.vercel.app/). [GitHub Actions](https://github.com/Ostailor/encore/actions/workflows/ci.yml) runs the test suite independently.

The [Vercel deployment](https://encore-ostailor.vercel.app/) uses Vercel Hobby and Supabase Free. Checkout is simulated. The sample catalog gives each browser a private copy of a show when the visitor books or edits it. Newly published shows use shared inventory. Anyone with the invitation can buy demo seats. Only the originating browser can manage the event, view orders and check guests in. Use fictional details, and keep the host cookie to retain access.

The hosted build uses PostgreSQL for waiting-room admission so it needs no separate Redis service. If the database is unavailable when the session starts, Encore offers a labeled browser-only demo of the sample catalog. Shared event publishing requires a connection. Race Lab caps live runs to protect the free quota. If capacity is unavailable it labels and plays a recorded PostgreSQL trace for the chosen scenario.

## Scope

Encore is a portfolio project. The [catalog](lib/shows.ts), [generated artwork](docs/artwork.md), locations, sales and attendance illustrate a fictional schedule. **Keep the shared `DEMO_MODE=true` configuration local.** It gives every visitor organizer access and simulates payment when Stripe is unconfigured. With both showcase and demo modes disabled, the full integration requires an `ORGANIZER_PASSWORD` for staff and sandbox credentials for checkout. Wallets use a 30-day browser session. Clearing cookies loses access to that wallet.

Published events use browser-based host ownership and static, single-use QR credentials. A commercial ticketing service would also need account recovery, staff delegation, payment reconciliation and operational monitoring.
