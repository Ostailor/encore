"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import {
  BarChart3,
  Camera,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDollarSign,
  LayoutGrid,
  LockKeyhole,
  LogOut,
  Move,
  Plus,
  RefreshCw,
  ScanLine,
  Ticket as TicketIcon,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { api } from "@/lib/api";
import { shows } from "@/lib/shows";
import type { Block, Show, Stats, Ticket } from "@/lib/types";
import s from "./Organizer.module.css";

const money = (n: number) => "$" + n.toLocaleString("en-US");
const percent = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const date = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "America/New_York",
});
const tabs = [
  { name: "Overview", icon: BarChart3 },
  { name: "Venue builder", icon: LayoutGrid },
  { name: "Check-in", icon: ScanLine },
] as const;
type Tab = (typeof tabs)[number]["name"];
type EventRow = Stats & { show: Show };
const message = (err: unknown) => (err instanceof Error ? err.message : "Please try again.");

export default function Organizer() {
  const [stats, setStats] = useState<Stats[]>([]);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [canSignOut, setCanSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("Overview");
  const [eventId, setEventId] = useState("");
  const dirty = useRef(false);
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await api<Stats[]>("stats");
      if (request !== latest.current) return;
      setStats(next);
      setError("");
    } catch (err) {
      if (request !== latest.current) return;
      if (message(err) === "Organizer access required") {
        setLocked(true);
        setStats([]);
      } else setError(message(err));
    }
  }, []);

  useEffect(() => {
    if (locked) return;
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 15000);
    return () => {
      clearInterval(timer);
      latest.current++;
    };
  }, [locked, refresh]);

  const hasEvents = stats.length > 0;
  useEffect(() => {
    if (!hasEvents) return;
    let active = true;
    api<{ demo: boolean }>("session")
      .then(({ demo }) => {
        if (active) setCanSignOut(!demo);
      })
      .catch(() => {
        if (active) setCanSignOut(true);
      });
    return () => {
      active = false;
    };
  }, [hasEvents]);

  async function signOut() {
    if (dirty.current && !window.confirm("Discard your unpublished layout changes?")) return;
    setBusy(true);
    try {
      await api("logout");
      latest.current++;
      dirty.current = false;
      setStats([]);
      setError("");
      setLocked(true);
      setTab("Overview");
      setEventId("");
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  const events = shows.flatMap((show) => {
    const row = stats.find((item) => item.eventId === show.id);
    return row ? [{ ...row, show }] : [];
  });
  const current = events.find((event) => event.eventId === eventId) ?? events[0];

  function navigate(next: Tab, id = eventId) {
    if (tab === next && eventId === id) return;
    if (dirty.current && !window.confirm("Discard your unpublished layout changes?")) return;
    dirty.current = false;
    setTab(next);
    setEventId(id);
    window.scrollTo({ top: 0 });
  }

  if (locked)
    return (
      <main className={s.page}>
        <form
          className={s.login}
          onSubmit={async (e) => {
            e.preventDefault();
            const password = new FormData(e.currentTarget).get("password");
            setBusy(true);
            try {
              await api("login", { password });
              setError("");
              setLocked(false);
            } catch (err) {
              setError(message(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <LockKeyhole size={28} color="#ff5a32" />
          <h1>Organizer access</h1>
          <label>
            Password
            <input required name="password" type="password" autoComplete="current-password" />
          </label>
          {error && (
            <p className={s.error} role="alert">
              {error}
            </p>
          )}
          <button className={s.primary} disabled={busy}>
            Sign in
          </button>
        </form>
      </main>
    );

  return (
    <main className={s.page}>
      <div className={s.heading}>
        <div className={s.row}>
          <h1>Organizer</h1>
          {canSignOut && hasEvents && (
            <button className={s.signout} disabled={busy} onClick={signOut}>
              <LogOut size={15} />
              Sign out
            </button>
          )}
        </div>
        <nav aria-label="Organizer" className={s.tabs}>
          {tabs.map(({ name, icon: Icon }) => (
            <button key={name} aria-pressed={tab === name} onClick={() => navigate(name)}>
              <Icon size={17} />
              {name}
            </button>
          ))}
        </nav>
      </div>
      {error && (
        <p role="alert" className={s.error}>
          {error}{" "}
          <button className={s.secondary} onClick={refresh}>
            Retry
          </button>
        </p>
      )}
      {!current && !error && <p role="status">Loading events…</p>}
      {current &&
        (tab === "Overview" ? (
          <Overview events={events} navigate={navigate} />
        ) : (
          <>
            <div className={s.toolbar}>
              <label className={s.select}>
                <select
                  aria-label="Choose event"
                  value={current.eventId}
                  onChange={(e) => navigate(tab, e.target.value)}
                >
                  {events.map(({ show }) => (
                    <option key={show.id} value={show.id}>
                      {show.title} · {date.format(new Date(show.date))}
                    </option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </label>
              <span>
                {current.show.venue} · {current.show.city}
              </span>
            </div>
            {tab === "Venue builder" ? (
              <Builder
                key={current.eventId}
                event={current}
                refresh={refresh}
                markDirty={(value) => {
                  dirty.current = value;
                }}
              />
            ) : (
              <Scanner key={current.eventId} event={current} refresh={refresh} />
            )}
          </>
        ))}
    </main>
  );
}

function Overview({ events, navigate }: { events: EventRow[]; navigate: (tab: Tab, id: string) => void }) {
  const [metric, setMetric] = useState<"revenue" | "sold">("revenue");
  const sum = (key: Exclude<keyof Stats, "blocks" | "eventId">) => events.reduce((n, e) => n + e[key], 0);
  const sold = sum("sold"),
    held = sum("held"),
    capacity = sum("capacity"),
    inside = sum("checkedIn");
  const top = [...events].sort((a, b) => b[metric] - a[metric]).slice(0, 5);
  const summary = [
    {
      icon: CircleDollarSign,
      label: "Gross revenue",
      value: money(sum("revenue")),
      detail: `Across ${events.length} events`,
    },
    {
      icon: TicketIcon,
      label: "Tickets sold",
      value: sold.toLocaleString(),
      detail: `${percent(sold, capacity)}% of capacity`,
    },
    {
      icon: Users,
      label: "Checked in",
      value: inside.toLocaleString(),
      detail: `${percent(inside, sold)}% of ticket holders`,
    },
  ];
  const breakdown = [
    { name: "Sold", count: sold, color: "#ff603b" },
    { name: "On hold", count: held, color: "#ffd9aa" },
    { name: "Available", count: capacity - sold - held, color: "#47474f" },
  ];
  const arc = (n: number) => (capacity ? (n / capacity) * 360 : 0) + "deg";
  return (
    <>
      <div className={s.kpi}>
        {summary.map(({ icon: Icon, label, value, detail }) => (
          <section key={label}>
            <div>
              <Icon size={18} />
              {label}
            </div>
            <strong>{value}</strong>
            <p>{detail}</p>
          </section>
        ))}
      </div>
      <div className={s.charts}>
        <section className={s.panel}>
          <div className={s.row}>
            <h2>Top events</h2>
            <label className={s.select}>
              <select
                aria-label="Rank events by"
                value={metric}
                onChange={(e) => setMetric(e.target.value === "sold" ? "sold" : "revenue")}
              >
                <option value="revenue">Revenue</option>
                <option value="sold">Tickets sold</option>
              </select>
              <ChevronDown size={14} />
            </label>
          </div>
          <ol className={s.chart}>
            {top.map(({ show, ...e }) => (
              <li key={show.id}>
                <span title={show.title}>{show.title}</span>
                <div>
                  <div style={{ width: (e[metric] / (top[0][metric] || 1)) * 100 + "%" }} />
                </div>
                <b>{metric === "revenue" ? money(e.revenue) : e.sold}</b>
              </li>
            ))}
          </ol>
        </section>
        <section className={s.panel}>
          <h2>Seat availability</h2>
          <div className={s.capacity}>
            <div
              className={s.donut}
              style={{
                background: `conic-gradient(#ff603b ${arc(sold)}, #ffd9aa 0 ${arc(sold + held)}, #47474f 0)`,
              }}
            >
              <div>
                <b>{capacity.toLocaleString()}</b>Seats
              </div>
            </div>
            <div className={s.legend}>
              {breakdown.map(({ name, count, color }) => (
                <div key={name}>
                  <i style={{ background: color }} />
                  {name}
                  <b>{count.toLocaleString()}</b>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>All events</h2>
          <span className={s.live}>Updates every 15s</span>
        </div>
        <div className={s.table}>
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>Date</th>
                <th>Sold / Capacity</th>
                <th>Revenue</th>
                <th>Checked in</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {events.map(({ show, sold, revenue, capacity, checkedIn }) => (
                <tr key={show.id}>
                  <td>
                    <div className={s.event}>
                      <div style={{ backgroundImage: `url("${show.image}")` }} />
                      <div>
                        <b>{show.title}</b>
                        <p>{show.venue}</p>
                      </div>
                    </div>
                  </td>
                  <td>{date.format(new Date(show.date))}</td>
                  <td data-heading="Sold">
                    {sold} / {capacity}
                    <div className={s.progress}>
                      <div style={{ width: percent(sold, capacity) + "%" }} />
                    </div>
                  </td>
                  <td data-heading="Revenue">{money(revenue)}</td>
                  <td data-heading="Checked in">
                    {checkedIn} <span>({percent(checkedIn, sold)}%)</span>
                  </td>
                  <td>
                    <button className={s.secondary} onClick={() => navigate("Venue builder", show.id)}>
                      Layout <ChevronRight size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

type ToolProps = { event: EventRow; refresh: () => Promise<void> };

function readQR(
  source: HTMLVideoElement | ImageBitmap,
  canvas: HTMLCanvasElement,
  decode: typeof import("jsqr").default,
) {
  const width = source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height = source instanceof HTMLVideoElement ? source.videoHeight : source.height;
  if (!width || !height) return;
  const scale = Math.min(1, 1400 / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Cannot read this image.");
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  const frame = context.getImageData(0, 0, canvas.width, canvas.height);
  return decode(frame.data, frame.width, frame.height)?.data;
}

function Scanner({ event, refresh }: ToolProps) {
  const video = useRef<HTMLVideoElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [running, setRunning] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");
  const { eventId, sold, checkedIn, show } = event;

  const checkIn = useCallback(
    async (ticketId: string) => {
      setTicket(null);
      setError("");
      setBusy(true);
      try {
        const result = await api<Ticket>("checkIn", { ticketId: ticketId.trim(), eventId });
        setTicket(result);
        setManual("");
        void refresh();
      } catch (err) {
        setError(message(err));
      } finally {
        setBusy(false);
      }
    },
    [eventId, refresh],
  );

  useEffect(() => {
    if (!running || !video.current) return;
    const preview = video.current;
    let stream: MediaStream | undefined,
      cancelled = false,
      timer: number | undefined;
    const stop = () => {
      window.clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
      preview.srcObject = null;
    };
    const fail = () => {
      if (cancelled) return;
      setRunning(false);
      setError("Camera unavailable. Allow camera access over HTTPS or localhost, or upload an image.");
    };
    async function start() {
      const { default: decode } = await import("jsqr");
      if (cancelled) return;
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      preview.srcObject = stream;
      await preview.play();
      if (cancelled) return;
      const canvas = document.createElement("canvas");
      timer = window.setInterval(() => {
        if (preview.readyState < 2 || cancelled) return;
        try {
          const code = readQR(preview, canvas, decode);
          if (code) {
            stop();
            setRunning(false);
            void checkIn(code);
          }
        } catch {
          fail();
        }
      }, 220);
    }
    start().catch(fail);
    return () => {
      cancelled = true;
      stop();
    };
  }, [running, checkIn]);

  async function scanFile(file: File) {
    setBusy(true);
    setError("");
    setTicket(null);
    let bitmap: ImageBitmap | undefined;
    try {
      const { default: decode } = await import("jsqr");
      bitmap = await createImageBitmap(file);
      const code = readQR(bitmap, document.createElement("canvas"), decode);
      if (!code) throw new Error();
      await checkIn(code);
    } catch {
      setError("No QR code found. Upload a clear image of the whole code.");
    } finally {
      bitmap?.close();
      setBusy(false);
    }
  }

  return (
    <div className={s.tools}>
      <section className={s.panel}>
        <div className={s.camera}>
          {running ? (
            <>
              <video ref={video} autoPlay muted playsInline />
              <span />
            </>
          ) : ticket ? (
            <div className={s.admitted} role="status">
              <CircleCheck size={58} />
              <h2>Checked in</h2>
              <p>{show.title}</p>
              <b>
                {ticket.seat.section} · Row {ticket.seat.row} · Seat {ticket.seat.number}
              </b>
            </div>
          ) : (
            <div>
              <ScanLine size={54} />
              <h2>{busy ? "Verifying ticket…" : "Scan a ticket"}</h2>
              <p>Scanning a valid code checks the guest in.</p>
            </div>
          )}
        </div>
        <div className={s.actions}>
          <button
            className={s.primary}
            disabled={busy}
            onClick={() => {
              setTicket(null);
              setError("");
              setRunning(!running);
            }}
          >
            <Camera size={17} />
            {running ? "Stop camera" : ticket ? "Scan next" : "Start camera"}
          </button>
          <button className={s.secondary} disabled={running || busy} onClick={() => upload.current?.click()}>
            <Upload size={17} />
            Upload QR
          </button>
          <input
            type="file"
            accept="image/*"
            hidden
            ref={upload}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void scanFile(file);
              e.target.value = "";
            }}
          />
        </div>
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
      </section>
      <section className={s.panel}>
        <h2>Attendance</h2>
        <div className={s.attendance}>
          <strong>{checkedIn}</strong> of {sold} checked in
        </div>
        <div className={s.progress}>
          <div style={{ width: percent(checkedIn, sold) + "%" }} />
        </div>
        <hr />
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void checkIn(manual);
          }}
        >
          <h2>Manual check-in</h2>
          <label>
            Ticket ID
            <input
              autoComplete="off"
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Paste ticket ID"
              required
            />
          </label>
          <button className={s.secondary} disabled={running || busy || !manual.trim()}>
            <Check size={17} />
            Check in
          </button>
        </form>
      </section>
    </div>
  );
}

const pitch = 23;
const width = (b: Block) => pitch * (b.cols - 1);
const height = (b: Block) => pitch * (b.rows - 1);
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));
function position(b: Block, x: number, y: number) {
  return { ...b, x: clamp(x, 25, 735 - width(b)), y: clamp(y, 94, 465 - height(b)) };
}
function overlaps(a: Block, b: Block) {
  return (
    a.id !== b.id &&
    a.x < b.x + width(b) + pitch &&
    a.x + width(a) + pitch > b.x &&
    a.y < b.y + height(b) + 2 * pitch &&
    a.y + height(a) + 2 * pitch > b.y
  );
}

function addBlock(blocks: Block[], price: number): Block {
  let count = blocks.length + 1;
  while (blocks.some((b) => b.name === "Section " + count)) count++;
  const newBlock = {
    id: crypto.randomUUID(),
    name: "Section " + count,
    rows: 2,
    cols: 3,
    price,
    x: 345,
    y: 245,
  };
  for (const size of [newBlock, { ...newBlock, rows: 1, cols: 1 }]) {
    for (let y = 94; y <= 465 - height(size); y += 5) {
      for (let x = 25; x <= 735 - width(size); x += 5) {
        const candidate = { ...size, x, y };
        if (!blocks.some((b) => overlaps(candidate, b))) return candidate;
      }
    }
  }
  return newBlock;
}

function Builder({ event, refresh, markDirty }: ToolProps & { markDirty: (dirty: boolean) => void }) {
  const [draft, setDraft] = useState<Block[] | null>(null);
  const [selected, setSelected] = useState(event.blocks[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const drag = useRef<{ start: Block; x: number; y: number; scale: number } | null>(null);
  const blocks = draft ?? event.blocks;
  const block = blocks.find((b) => b.id === selected) ?? blocks[0];
  const capacity = blocks.reduce((sum, b) => sum + b.rows * b.cols, 0);
  const conflicts = blocks.filter((a) => blocks.some((b) => overlaps(a, b)));
  const issue = event.held
    ? "Publishing is paused while guests have active seat holds."
    : conflicts.length
      ? "Move sections apart to allow space for seats and labels."
      : blocks.some((b) => !b.name.trim() || !b.price || !b.cols || !b.rows)
        ? "Complete all section fields."
        : new Set(blocks.map((b) => b.name.trim().toLowerCase())).size < blocks.length
          ? "Section names must be unique."
          : "";

  useEffect(() => {
    if (!draft) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [draft]);

  function edit(next: Block[] | null) {
    if (busy) return;
    setDraft(next);
    markDirty(Boolean(next));
    setSaved(false);
    setError("");
  }

  function update(change: Partial<Block>, base = block) {
    const next = { ...base, ...change };
    edit(blocks.map((b) => (b.id === base.id ? position(next, next.x, next.y) : b)));
  }

  function move(e: PointerEvent<SVGGElement>) {
    const origin = drag.current;
    if (!origin || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    update(
      {
        x: origin.start.x + (e.clientX - origin.x) * origin.scale,
        y: origin.start.y + (e.clientY - origin.y) * origin.scale,
      },
      origin.start,
    );
  }

  async function publish() {
    setBusy(true);
    setError("");
    try {
      await api("layout", {
        eventId: event.eventId,
        blocks: blocks.map((b) => ({ ...b, name: b.name.trim() })),
      });
      await refresh();
      setDraft(null);
      markDirty(false);
      setSaved(true);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={s.tools}>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>{capacity} seats</h2>
          <button
            className={s.secondary}
            disabled={busy || blocks.length >= 16}
            onClick={() => {
              const item = addBlock(blocks, event.show.price);
              setSelected(item.id);
              edit([...blocks, item]);
            }}
          >
            <Plus size={16} />
            Add section
          </button>
        </div>
        <svg className={s.canvas} viewBox="0 0 760 490" aria-label="Venue layout">
          <rect x="225" y="14" width="310" height="44" rx="10" fill="#2d2d34" />
          <text
            x="380"
            y="41"
            textAnchor="middle"
            fill="#d1d1d9"
            fontSize="14"
            fontWeight="700"
            letterSpacing="4"
          >
            STAGE
          </text>
          {blocks.map((b) => {
            const w = Math.max(0, width(b)),
              h = Math.max(0, height(b));
            const color = conflicts.includes(b) ? "#ff658c" : b === block ? "#ff653d" : "#9999af";
            return (
              <g
                key={b.id}
                transform={`translate(${b.x} ${b.y})`}
                tabIndex={0}
                role="button"
                aria-pressed={b === block}
                aria-label={b.name}
                onFocus={() => setSelected(b.id)}
                onKeyDown={(e) => {
                  const arrows = {
                    ArrowLeft: [-1, 0],
                    ArrowRight: [1, 0],
                    ArrowUp: [0, -1],
                    ArrowDown: [0, 1],
                  };
                  if (!(e.key in arrows)) return;
                  e.preventDefault();
                  const [x, y] = arrows[e.key as keyof typeof arrows];
                  const step = e.shiftKey ? 10 : 1;
                  update({ x: b.x + x * step, y: b.y + y * step }, b);
                }}
                onPointerDown={(e) => {
                  if (busy || !e.isPrimary || e.button !== 0) return;
                  const svg = e.currentTarget.ownerSVGElement!;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    start: b,
                    x: e.clientX,
                    y: e.clientY,
                    scale: 760 / svg.getBoundingClientRect().width,
                  };
                  setSelected(b.id);
                }}
                onPointerMove={move}
                onLostPointerCapture={() => {
                  drag.current = null;
                }}
              >
                <rect
                  x="-11"
                  y="-32"
                  width={w + 22}
                  height={h + 43}
                  rx="8"
                  stroke={color}
                  strokeOpacity={b === block ? 1 : 0.24}
                  fill={color}
                  fillOpacity={b === block ? 0.11 : 0.04}
                />
                <text x={w / 2} y={-18} fill={color} textAnchor="middle" fontWeight={700} fontSize="12">
                  {b.name.length * 7 > w + 20
                    ? b.name.slice(0, Math.max(1, Math.floor(w / 7))) + "…"
                    : b.name}
                </text>
                {Array.from({ length: b.rows * b.cols }, (_, i) => (
                  <circle
                    key={i}
                    cx={(i % b.cols) * pitch}
                    cy={Math.floor(i / b.cols) * pitch}
                    r="7.2"
                    fill={color}
                  />
                ))}
              </g>
            );
          })}
        </svg>
        <p className={s.hint}>
          <Move size={15} />
          Drag sections or use arrow keys to move them.
        </p>
      </section>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>Section settings</h2>
          <button
            className={s.delete}
            aria-label="Delete section"
            disabled={busy || blocks.length === 1}
            onClick={() => {
              const next = blocks.filter((b) => b !== block);
              setSelected(next[0].id);
              edit(next);
            }}
          >
            <Trash2 size={17} />
          </button>
        </div>
        <label className={s.select}>
          <select aria-label="Select section" value={block.id} onChange={(e) => setSelected(e.target.value)}>
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name || "Untitled"} · {money(b.price)}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void publish();
          }}
        >
          <label>
            Name
            <input
              required
              disabled={busy}
              maxLength={24}
              value={block.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <div className={s.fields}>
            {(["rows", "cols", "price"] as const).map((field) => {
              const max = { rows: 17, cols: 28, price: 10000 }[field];
              return (
                <label key={field}>
                  {{ rows: "Rows", cols: "Columns", price: "Price ($)" }[field]}
                  <input
                    type="number"
                    min={1}
                    max={max}
                    required
                    disabled={busy}
                    value={block[field] || ""}
                    onChange={(e) => update({ [field]: clamp(+e.target.value, 0, max) })}
                  />
                </label>
              );
            })}
          </div>
          <p>
            {block.rows * block.cols} seats · {money(block.rows * block.cols * block.price)} at capacity
          </p>
          <hr />
          <button className={s.primary} disabled={busy || !draft || !!issue}>
            {busy ? "Publishing…" : "Publish layout"}
          </button>
          <button type="button" className={s.secondary} disabled={busy || !draft} onClick={() => edit(null)}>
            <RefreshCw size={14} />
            Reset changes
          </button>
          {saved && (
            <p className={s.success} role="status">
              <Check size={16} />
              Layout published
            </p>
          )}
          {(issue || error) && (
            <p className={s.error} role="alert">
              <CircleAlert size={16} />
              {issue || error}
            </p>
          )}
          {event.sold > 0 && <p>Keep the names and seat numbers of sections with sold tickets.</p>}
        </form>
      </section>
    </div>
  );
}
