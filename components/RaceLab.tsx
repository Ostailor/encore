"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Check,
  CircleAlert,
  Database,
  Download,
  Gauge,
  Layers3,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  Ticket,
  Users,
  Zap,
} from "lucide-react";
import {
  scenarios,
  type Scenario,
  type Outcome,
  type Proof,
  type Frame,
} from "@/lib/lab";
import { TourGuide } from "./TourGuide";
import { tourEvent } from "@/lib/tour";
import { session } from "@/lib/api";
import benchmark from "@/docs/load.json";
import s from "./RaceLab.module.css";

const number = (n: number) => n.toLocaleString("en-US");
const ms = (n: number) => n.toFixed(1) + " ms";
const baseline = benchmark.scenarios.filter((v) => v.buyers === 1000);

type Trial = {
  build: string;
  scenarios: {
    kind: string;
    buyers: number;
    p95Ms: number;
    elapsedMs: number;
  }[];
};
const trials =
  (benchmark as { comparison?: { trials: Trial[] } }).comparison?.trials ?? [];
function medianFor(kind: string, build: string, field: "p95Ms" | "elapsedMs") {
  const values = trials
    .filter((t) => t.build === build)
    .flatMap((t) =>
      t.scenarios
        .filter((r) => r.kind === kind && r.buyers === 1000)
        .map((r) => r[field]),
    )
    .sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)];
}
function Comparison() {
  const [metric, setMetric] = useState<"p95Ms" | "elapsedMs">("elapsedMs");
  if (!trials.length) return null;
  const maximum = Math.max(
    ...baseline.map((r) => medianFor(r.kind, "baseline", metric)),
    ...baseline.map((r) => medianFor(r.kind, "current", metric)),
  );
  return (
    <div className={s.compare}>
      <div className={s.compareHead}>
        <h3>Before and after seat locking</h3>
        <div>
          {(["elapsedMs", "p95Ms"] as const).map((field) => (
            <button
              key={field}
              aria-pressed={metric === field}
              onClick={() => setMetric(field)}
            >
              {field === "elapsedMs" ? "Total time" : "p95 latency"}
            </button>
          ))}
        </div>
      </div>
      <div className={s.key}>
        <span>Event lock</span>
        <span>Seat locks</span>
      </div>
      {baseline.map((row) => {
        const before = medianFor(row.kind, "baseline", metric),
          after = medianFor(row.kind, "current", metric);
        return (
          <div key={row.kind} className={s.pair}>
            <strong>{scenarios[row.kind as Scenario].name}</strong>
            <div>
              {[before, after].map((v, i) => (
                <div key={i}>
                  <i style={{ width: (v / maximum) * 100 + "%" }} />
                  <span>{ms(v)}</span>
                </div>
              ))}
            </div>
            <b>{((after / before - 1) * 100).toFixed(1)}%</b>
          </div>
        );
      })}
      <p>
        Median of five local runs per build at 1,000 buyers. Shorter bars are
        faster. The table above shows the first run of the current build.
      </p>
    </div>
  );
}
function Arena({
  buyers,
  results,
  live,
  done,
}: {
  buyers: number;
  results: Outcome[];
  live: boolean;
  done: boolean;
}) {
  const placement = useMemo(() => {
    // Radial bands preserve the same buyer's location throughout a replay.
    const rings = buyers === 100 ? 3 : buyers === 500 ? 7 : 10;
    const positions: { x: number; y: number }[] = [];
    for (let r = 0; r < rings; r++) {
      const radius = 103 + (r / (rings - 1)) * 84;
      const count =
        r === rings - 1
          ? buyers - positions.length
          : Math.round((buyers * radius) / (rings * 145));
      for (let j = 0; j < count; j++) {
        const theta = ((j + r * 0.36) * Math.PI * 2) / count;
        positions.push({
          x: 210 + Math.cos(theta) * radius,
          y: 210 + Math.sin(theta) * radius,
        });
      }
    }
    return positions;
  }, [buyers]);
  const map = new Map(results.map((v) => [v.buyer, v.result]));
  const winner = results.find((v) => v.result === "won");
  const spot = winner && placement[winner.buyer - 1];
  return (
    <div className={s.arena}>
      <svg
        viewBox="0 0 420 420"
        role="img"
        aria-label={
          number(buyers) + " buyers, " + results.length + " completed"
        }
      >
        <circle
          cx="210"
          cy="210"
          r="202"
          fill="none"
          stroke="#666473"
          strokeWidth="5"
          strokeDasharray="1 11"
          opacity=".5"
        />
        <circle
          cx="210"
          cy="210"
          r="196"
          fill="none"
          stroke="#ff5a32"
          strokeWidth="2"
          pathLength={1}
          strokeDasharray={1}
          strokeDashoffset={1 - results.length / buyers}
          transform="rotate(-90 210 210)"
        />
        {placement.map(({ x, y }, i) => {
          const result = map.get(i + 1);
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={
                result === "won"
                  ? 5
                  : buyers === 100
                    ? 5.6
                    : buyers === 500
                      ? 3.3
                      : 2.35
              }
              className={s[result || "pending"]}
            ></circle>
          );
        })}
        {spot && (
          <circle
            cx={spot.x}
            cy={spot.y}
            r="9"
            stroke="#71f3c5"
            strokeWidth="1.8"
            fill="none"
          />
        )}
        <circle cx="210" cy="210" r="88" fill="#0e0e11" stroke="#ffffff24" />
      </svg>
      <div className={s.center}>
        <Users size={20} />
        <strong>{number(live ? results.length : buyers)}</strong>
        <span>{live ? "Settled" : done ? "Buyers raced" : "Buyers ready"}</span>
      </div>
    </div>
  );
}

export default function RaceLab({ guided = false }: { guided?: boolean }) {
  const [kind, setKind] = useState<Scenario>("hot");
  const [buyers, setBuyers] = useState(1000);
  const [outcomes, setOutcomes] = useState<Outcome[]>([]);
  const [recorded, setRecorded] = useState(false);
  const [proof, setProof] = useState<Proof>();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [progress, setProgress] = useState(1),
    [playing, setPlaying] = useState(false);
  const frame = useRef(0);
  const panel = useRef<HTMLDivElement>(null);
  function replay() {
    if (!playing)
      panel.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (progress === 1) setProgress(0);
    setPlaying(!playing);
  }
  const scenario = scenarios[kind];
  const duration = proof?.elapsed || 0;
  const data =
    progress === 1
      ? outcomes
      : outcomes.filter((v) => v.ms <= progress * duration);
  const wins = data.filter((v) => v.result === "won");
  const conflicts = data.filter((v) => v.result === "conflict").length;
  const finished = !!proof && progress === 1;
  const sorted = outcomes.map((o) => o.ms).sort((a, b) => a - b);
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1];
  const buckets = Array.from({ length: 48 }, () => 0);
  for (const item of outcomes)
    buckets[
      Math.min(
        47,
        Math.floor((48 * item.ms) / (duration || sorted.at(-1) || 1)),
      )
    ]++;
  const max = Math.max(...buckets, 1);
  function reset() {
    setOutcomes([]);
    setProof(undefined);
    setProgress(1);
    setPlaying(false);
    setError("");
    setRecorded(false);
  }
  async function recordedRun() {
    const res = await fetch("/traces/" + kind + "-" + buyers + ".json");
    if (!res.ok) throw Error("Recording unavailable.");
    const trace = (await res.json()) as {
      proof: Proof;
      results: [number, number, number, string][];
    };
    setOutcomes(
      trace.results.map(([buyer, ms, won, seats]) => ({
        buyer,
        ms,
        result: won ? "won" : "conflict",
        seats: seats.split(","),
      })),
    );
    setProof(trace.proof);
    setRecorded(true);
    if (guided) tourEvent("recording");
    setProgress(0);
    setPlaying(true);
  }
  async function start() {
    if (busy) return;
    reset();
    setBusy(true);
    try {
      if ((await session()).offline) return await recordedRun();
      const res = await fetch("/api/race", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, buyers }),
      });
      if (
        process.env.NEXT_PUBLIC_SHOWCASE === "true" &&
        [429, 503, 504].includes(res.status)
      )
        return await recordedRun();
      if (!res.ok) throw Error((await res.json()).error);
      const stream = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "",
        complete = false;
      for (;;) {
        const { value, done } = await stream.read();
        if (done) break;
        buf += value;
        const lines = buf.split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          const msg = JSON.parse(line) as Frame;
          if (msg.error) throw Error(msg.error);
          setOutcomes((prev) => prev.concat(msg.batch));
          if (msg.proof) {
            complete = true;
            setProof(msg.proof);
            if (guided && msg.proof.verified) tourEvent("race");
          }
        }
      }
      if (!complete) throw Error("The run was interrupted. Please try again.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Run failed.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!playing) return;
    const start = performance.now() - progress * 6500;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 6500));
      setProgress(p);
      if (p < 1) frame.current = requestAnimationFrame(tick);
      else setPlaying(false);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [playing]);
  function save() {
    const url = URL.createObjectURL(
      new Blob(
        [JSON.stringify({ kind, buyers, recorded, proof, outcomes }, null, 2)],
        {
          type: "application/json",
        },
      ),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "encore-" + kind + "-" + buyers + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  }
  return (
    <>
      {guided && (
        <TourGuide
          done={!!proof?.verified}
          hint={
            busy
              ? "Each dot is a buyer. Orange means a blocked conflict and green means a completed purchase."
              : recorded
                ? "This is a recorded trace. Scrub through the replay or choose Next to try the waiting room."
                : proof?.verified
                  ? proof.tickets +
                    " " +
                    (proof.tickets === 1 ? "ticket" : "tickets") +
                    ", " +
                    proof.duplicates +
                    " duplicates. Replay the race or choose Next to join the waiting room."
                  : kind === "hot"
                    ? "Select “Run live race” to see " +
                      number(buyers) +
                      " buyers compete for the last seat."
                    : kind === "overlap"
                      ? "Run the race. Each pair of seats must sell together or both stay available."
                      : "Run the race to see if 96 seats can sell out without a single double booking."
          }
        />
      )}
      <main className={"wrap " + s.lab + (guided ? " " + s.guided : "")}>
        <div className={s.top}>
          <div>
            <div className={s.kicker}>
              <Activity size={15} />
              Concurrency lab
            </div>
            <h1>Race for tickets</h1>
          </div>
          <a
            href="https://github.com/Ostailor/encore/blob/main/docs/load.md"
            target="_blank"
            rel="noreferrer"
          >
            Benchmark report <ArrowUpRight size={16} />
          </a>
        </div>
        <div ref={panel} className={s.instrument}>
          <div className={s.display}>
            <div className={s.badges}>
              <span className={s.status} data-live={busy || playing}>
                <i />
                {busy
                  ? "Running"
                  : playing
                    ? "Replay"
                    : proof
                      ? progress < 1
                        ? "Paused"
                        : "Complete"
                      : "Standby"}
              </span>
              <span>
                <Database size={14} />
                {recorded ? "Recorded PostgreSQL run" : "PostgreSQL"}
              </span>
            </div>
            <Arena
              buyers={buyers}
              results={data}
              live={busy || playing || progress < 1}
              done={finished}
            />
            <div className={s.legend}>
              {[
                ["pending", "Waiting", buyers - data.length],
                ["conflict", "Blocked", conflicts],
                ["won", "Purchased", wins.length],
              ].map(([id, title, count]) => (
                <span key={id}>
                  <i className={s[id]} />
                  {title} <b>{number(Number(count))}</b>
                </span>
              ))}
            </div>
          </div>
          <div className={s.controls}>
            <h2>Choose a scenario</h2>
            <div className={s.scenarios}>
              {(Object.keys(scenarios) as Scenario[]).map((id, i) => {
                const Icon = [Ticket, Layers3, Users][i];
                return (
                  <button
                    key={id}
                    onClick={() => {
                      reset();
                      setKind(id);
                    }}
                    disabled={busy}
                    aria-pressed={kind === id}
                  >
                    <Icon size={20} />
                    {scenarios[id].name}
                  </button>
                );
              })}
            </div>
            <p>{scenario.description}</p>
            <h2>Concurrent buyers</h2>
            <div className={s.count}>
              {[100, 500, 1000].map((v) => (
                <button
                  key={v}
                  aria-pressed={buyers === v}
                  onClick={() => {
                    reset();
                    setBuyers(v);
                  }}
                  disabled={busy}
                >
                  {number(v)}
                </button>
              ))}
            </div>
            <div className={s.runActions}>
              <button className={s.launch} onClick={start} disabled={busy}>
                {busy ? (
                  <LoaderCircle className={s.spin} />
                ) : (
                  <Zap size={18} fill="currentColor" />
                )}
                {busy ? "Racing…" : proof ? "Run again" : "Run live race"}
              </button>
              {proof && (
                <button onClick={replay}>
                  {playing ? <Pause size={16} /> : <RotateCcw size={16} />}
                  {playing ? "Pause" : "Replay"}
                </button>
              )}
            </div>
            {recorded && (
              <p className={s.caption} role="status">
                Live capacity is unavailable. Replaying a recorded local
                database run with these settings.
              </p>
            )}
            {error ? (
              <p role="alert" className={s.error}>
                {error}
              </p>
            ) : proof ? (
              <div className={s.proof} data-pass={proof.verified} role="status">
                {proof.verified ? (
                  <Check size={20} />
                ) : (
                  <CircleAlert size={20} />
                )}
                <div>
                  <strong>
                    {proof.verified ? "Inventory verified" : "Audit failed"}
                  </strong>
                  <span>
                    {proof.tickets} {proof.tickets === 1 ? "ticket" : "tickets"}{" "}
                    · {proof.duplicates} duplicates · {proof.partial} partial
                    orders
                  </span>
                </div>
              </div>
            ) : (
              <p className={s.caption}>
                Each dot represents a buyer. The server runs real reservations
                and issues test tickets for a temporary event. No payments or
                catalog changes.
              </p>
            )}
          </div>
        </div>
        {!!proof && (
          <section className={s.trace}>
            <div className={s.traceTitle}>
              <h2>Race replay</h2>
              <button onClick={save}>
                <Download size={16} />
                Export trace
              </button>
            </div>
            <div className={s.metrics}>
              {[
                ["Total time", ms(proof.elapsed)],
                ["Median", ms(percentile(0.5))],
                ["95th percentile", ms(percentile(0.95))],
                [
                  "Throughput",
                  number(Math.round((buyers * 1000) / proof.elapsed)) + " /s",
                ],
              ].map(([label, value]) => (
                <div key={label}>
                  <small>{label}</small>
                  <b>{value}</b>
                </div>
              ))}
            </div>
            <div className={s.scrub}>
              <button
                aria-label={playing ? "Pause replay" : "Play replay"}
                onClick={replay}
              >
                {playing ? (
                  <Pause />
                ) : progress === 1 ? (
                  <RotateCcw />
                ) : (
                  <Play />
                )}
              </button>
              <div className={s.bars}>
                {buckets.map((v, i) => (
                  <div
                    key={i}
                    style={{
                      height: Math.max(6, (v / max) * 100) + "%",
                      background: i / 48 < progress ? "#ff6940" : "#3b3b41",
                    }}
                  />
                ))}
                <input
                  type="range"
                  min={0}
                  max={1000}
                  aria-label="Replay position"
                  value={Math.round(progress * 1000)}
                  onChange={(e) => {
                    setPlaying(false);
                    setProgress(+e.target.value / 1000);
                  }}
                />
              </div>
              <span>{ms(progress * duration)}</span>
            </div>
            <p>
              Drag through the measured completion times. {proof.pool} database
              connections shared by {number(buyers)} buyer tasks.{" "}
              {wins.length > 0 && (
                <>
                  First purchase by buyer #{wins[0].buyer} at {ms(wins[0].ms)}{" "}
                  for {wins[0].seats.join(" + ")}.
                </>
              )}
            </p>
          </section>
        )}
        <section className={s.report}>
          <h2>
            <Gauge size={20} /> HTTP benchmark
          </h2>
          <p>
            Recorded separately against a production build with 1,000
            independent HTTP sessions per scenario. Includes reservation and
            demo checkout.
          </p>
          <div className={s.table}>
            <table>
              <thead>
                <tr>
                  {[
                    "Scenario",
                    "Orders",
                    "Conflicts",
                    "Tickets",
                    "Duplicates",
                    "p95",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {baseline.map((row) => (
                  <tr key={row.kind}>
                    <td>{scenarios[row.kind as Scenario].name}</td>
                    <td>{row.winners}</td>
                    <td>{row.conflicts}</td>
                    <td>{row.tickets}</td>
                    <td>{row.duplicates}</td>
                    <td>{ms(row.p95Ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            HTTP tests use a 288-seat venue. Interactive runs use smaller
            temporary layouts and execute directly through the inventory
            service.
          </p>
          <Comparison />
        </section>
      </main>
    </>
  );
}
