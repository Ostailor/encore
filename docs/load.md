# 1,000 buyers over HTTP

[HTTP harness](../scripts/load.ts) · [Results and timelines](load.json) · [Earlier baseline trace](load-baseline.json) · [Database contention test](race.md)

**One buyer won the last seat in every run.** Across five pairs of production builds, the harness completed 38,750 buyer journeys over 42,640 timed HTTP requests. Database checks found zero duplicate tickets, partial carts or unexpected sales.

## What changed

The [earlier build](https://github.com/Ostailor/encore/commit/05a08fb) locked the entire event for every purchase. A buyer in the balcony could block a buyer in the pit. The [current inventory code](../db/index.ts) takes a shared layout lock and transaction-scoped advisory locks for the buyer and selected seats, in a consistent order. It also combines conflict checks and reduces queries during fulfillment.

All three scenarios had 1,000 in-flight reservation requests. The table shows median wall time in milliseconds across five runs per build, with minimum and maximum times in parentheses. The final columns show the median of each run’s p95 buyer latency.

| Scenario | Earlier wall time | Current wall time | Reduction | Earlier p95 | Current p95 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Last seat | **591.15** (553.67–657.20) | **478.11** (455.12–612.56) | 19.1% | 571.70 | 461.37 |
| Overlapping carts | **724.71** (672.52–859.92) | **445.27** (437.02–482.47) | 38.6% | 689.91 | 426.69 |
| Sellout | **952.32** (927.90–1146.68) | **555.27** (543.21–588.18) | 41.7% | 920.91 | 539.61 |

The largest improvement was the sellout, where independent seat requests can proceed concurrently. Requests for a single seat must still serialize. Both versions passed the same correctness checks. These measurements compare the full builds, so they cannot isolate the effect of one SQL change.

## Inside one run

In the first current run, all 1,000 last-seat requests had been handed to the OS by **22.53 ms**. The client received the first full response at **159.56 ms**. The last buyer finished at **612.56 ms**. PostgreSQL held one paid order and one ticket.

| Scenario | Buyers | Orders | Conflicts | Tickets | p50 (ms) | p95 (ms) | p99 (ms) | Buyers/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Last seat | 25 | 1 | 24 | 1 | 27.37 | 33.45 | 35.65 | 701 |
| Last seat | 100 | 1 | 99 | 1 | 53.44 | 75.59 | 76.82 | 1274 |
| Last seat | 250 | 1 | 249 | 1 | 113.43 | 156.73 | 159.63 | 1546 |
| Last seat | 500 | 1 | 499 | 1 | 184.16 | 276.78 | 283.44 | 1750 |
| Last seat | 1000 | 1 | 999 | 1 | 392.23 | 593.34 | 608.83 | 1632 |
| Overlapping carts | 1000 | 96 | 904 | 192 | 340.93 | 463.93 | 480.56 | 2073 |
| Sellout | 1000 | 288 | 712 | 288 | 428.81 | 570.54 | 585.21 | 1700 |

The single-seat test shows the cost of contention. Doubling the burst from 500 to 1,000 buyers more than doubled p95 response time in this run while throughput flattened. Each row is a short burst on an Apple M4 Pro with Node.js 24.22.1 and PostgreSQL 17.11.

## How the test works

The [database test](race.md) checks how 100 PostgreSQL sessions handle a lock collision. This benchmark starts a production Next.js server on loopback, issues 1,000 signed guest sessions over HTTP and runs requests through the same routes as the UI. A successful buyer reserves seats, then immediately completes demo checkout. The regular fulfillment transaction writes the tickets.

Each client has its own keep-alive socket. The harness connects them in waves of 40 before starting the timer. At each load level it releases all buyers together and **requires every reservation request to be in flight at the same time**. It counts a request from the moment the HTTP client finishes handing its bytes to the OS until the client has received and parsed the full response. This measures client-side concurrency. The server still shares a pool of 12 database connections.

| Scenario | Requested inventory | Required result at 1,000 buyers |
| --- | --- | --- |
| Last seat | All buyers choose the same seat | 1 complete order, 999 conflicts and 1 ticket |
| Overlapping carts | 96 groups of three seats. Within each group, buyers choose either A+B or C+B | 96 complete orders, 904 conflicts and 192 tickets. The losing carts leave the other 96 seats untouched |
| Sellout | Every seat in a 288-seat venue attracts three or four buyers | 288 complete orders, 712 conflicts and 288 tickets |

The test clears only the disposable database between scenarios. It checks the **exact** set of issued seats for each order against the original request, including the owner, price, request key and final payment state. It also compares a winning wallet against the expected seats. Any unexpected status, transport failure, partial cart, duplicate sale or unaccounted hold fails the run. Only the specific seat-unavailable HTTP 409 counts as a conflict.

The last test sends 100 copies of one reservation request with the same cookie and idempotency key. All must return the same hold ID. Then 100 concurrent checkout calls must produce a single paid hold and one ticket. A further 100 independent scanner sessions race to admit that ticket. One must succeed and 99 must receive the already-checked-in response.

## Timing boundaries

- Buyer latency starts at the shared burst release. It ends at a reservation conflict or completed demo checkout, including dispatch time and application queueing. The reported percentiles use nearest rank across all buyers, so the last-seat distribution mostly reflects rejected requests.
- Throughput is completed buyer journeys per second, including conflicts. The timed request count includes reservation and checkout calls. Session setup, the initial seat map, database setup, wallet reads, verification queries, retry tests and scanner calls are outside the timed window.
- Timelines contain cumulative counts sampled at the first completion at least 25 ms after the previous sample and at the final completion. Ticket counts in the timeline use successful checkout responses. The final totals are checked against PostgreSQL.
- The client, production server and PostgreSQL run on one machine. This test exercises the inventory endpoints directly for a standard event. It excludes browser rendering, WAN latency, Redis admission, Realtime subscriptions and third-party payment latency. It cannot establish sustained traffic capacity or a production latency objective.

## Reproduce

Use the [local setup](../README.md#run-locally) with Node.js 24 and a local PostgreSQL user allowed to create databases. Leave port 3166 free. The full run opens 1,000 concurrent sockets at each end, so allow at least 2,048 file descriptors per process.

```sh
npm run build
npm run load -- --smoke
npm run load
```

The smoke test uses 100 clients, 24 seats and ten retries per collision test. The full test prints all seven scenarios to stdout. Pass `--record` to replace `docs/load.json` with a new report. Smoke tests cannot overwrite the published data.

### Compare the two builds

The published comparison uses the same harness for both builds. The command below extracts the earlier version into a temporary directory, copies the current benchmark there and builds both versions. It needs the repository's full Git history.

```sh
baseline=$(mktemp -d)
git archive 05a08fb | tar -x -C "$baseline"
cp scripts/load.ts "$baseline/scripts/"
(cd "$baseline" && npm ci && npm run build)
npm run build
npm run load -- --compare "$baseline" --record
```

Each pair runs the baseline first, followed by the current version. The harness starts a fresh production server and disposable database each time. Both use the same ascending request ramp. The 25-buyer case includes first use of the reservation and checkout paths. The 1,000-buyer cases use those paths after four smaller runs. The full timeline in [load.json](load.json) comes from the first current run. The `comparison.trials` array retains the counts, peak in-flight reservations, wall times and p95 measurements from every run. [load-baseline.json](load-baseline.json) is the original standalone trace from before the upgrade, excluded from the paired analysis.
