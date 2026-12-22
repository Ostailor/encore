"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import {
  Armchair,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Search,
  Undo2,
  Redo2,
  Minus,
  Expand,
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
import { api, guestTab, session } from "@/lib/api";
import { tourEvent } from "@/lib/tour";
import { useLive } from "@/lib/live";
import { ActivityFeed, GuestList, HostBanner, OwnedShows } from "./GuestList";
import { shows as demoShows } from "@/lib/shows";
import type { Block, Show, Stats, Ticket } from "@/lib/types";
import s from "./Organizer.module.css";

const money = (n: number) => "$" + n.toLocaleString("en-US");
const percent = (n: number, total: number) =>
  total ? Math.round((n / total) * 100) : 0;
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
const message = (err: unknown) =>
  err instanceof Error ? err.message : "Please try again.";

type OrganizerProps = {
  catalog: Show[];
  onCreate: () => void;
  onBook: (show: Show) => void;
  focusId?: string;
  onFocusChange?: (id: string) => void;
  initialTool?: Tab;
  onToolChange?: (tool: Tab) => void;
  scanTicket?: Ticket;
};

export default function Organizer({
  catalog: shows,
  onCreate,
  onBook,
  focusId = "",
  onFocusChange,
  initialTool,
  scanTicket,
  onToolChange,
}: OrganizerProps) {
  const [stats, setStats] = useState<Stats[]>([]);
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [canSignOut, setCanSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(
    scanTicket ? "Check-in" : (initialTool ?? "Overview"),
  );
  const [eventId, setEventId] = useState(scanTicket?.eventId ?? focusId);
  const [detail, setDetail] = useState(!!focusId && tab === "Overview");
  const [samples, setSamples] = useState(
    !!initialTool && !focusId && !scanTicket?.show?.owned,
  );
  const [canCreate, setCanCreate] = useState(false);
  const [demo, setDemo] = useState(false);
  const [wallet, setWallet] = useState<Ticket[]>();
  const [walletTicket, setWalletTicket] = useState(scanTicket);
  const [loadingShow, setLoadingShow] = useState(false);
  const handledFocus = useRef(focusId);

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

  // An event can be published from an already mounted dashboard. Reload its
  // metrics immediately, and support direct links and browser navigation.
  useEffect(() => {
    if (focusId === handledFocus.current) return;
    handledFocus.current = focusId;
    setTab("Overview");
    setEventId(focusId);
    setDetail(!!focusId);
    setSamples(false);
    if (!focusId) {
      setLoadingShow(false);
      return;
    }
    let active = true;
    setLoadingShow(true);
    void refresh().finally(() => {
      if (active) setLoadingShow(false);
    });
    return () => {
      active = false;
    };
  }, [focusId, refresh]);

  const hasEvents = stats.length > 0;
  useEffect(() => {
    if (!demo || tab !== "Check-in" || locked) return;
    let active = true;
    async function load() {
      try {
        const items = await api<Ticket[]>("tickets");
        if (active)
          setWallet(items.filter((t) => !t.show?.published || t.show.owned));
      } catch {
        /* Manual entry and camera scanning still work. */
      }
    }
    void load();
    window.addEventListener("focus", load);
    return () => {
      active = false;
      window.removeEventListener("focus", load);
    };
  }, [demo, tab, locked]);
  useEffect(() => {
    if (!hasEvents) return;
    let active = true;
    session()
      .then(({ demo, offline }) => {
        if (active) {
          setCanSignOut(!demo);
          setDemo(demo && !guestTab());
          setCanCreate(demo && !offline && !guestTab());
        }
      })
      .catch(() => {
        if (active) setCanSignOut(true);
      });
    return () => {
      active = false;
    };
  }, [hasEvents]);

  async function signOut() {
    if (
      shows.some((show) => loadDraft(show.id)) &&
      !window.confirm("Sign out and discard your unpublished layouts?")
    )
      return;

    setBusy(true);
    try {
      await api("logout");
      for (const show of shows) clearDraft(show.id);
      latest.current++;

      setStats([]);
      setError("");
      setLocked(true);
      setTab("Overview");
      setDetail(false);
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
  const owned = events.filter((event) => event.eventId.startsWith("show-"));
  const examples = events.filter((event) => !event.eventId.startsWith("show-"));
  const showSamples = !owned.length || samples;
  const current =
    events.find((event) => event.eventId === eventId) ??
    (detail && eventId
      ? undefined
      : ((showSamples ? examples : owned)[0] ?? events[0]));

  useLive(
    (detail || tab !== "Overview") && current?.eventId.startsWith("show-")
      ? current.eventId
      : "",
    refresh,
  );

  const markAdmitted = useCallback((id: string) => {
    setWalletTicket((prev) =>
      prev?.id === id ? { ...prev, checkedIn: true } : prev,
    );
    setWallet((prev) =>
      prev?.map((item) =>
        item.id === id ? { ...item, checkedIn: true } : item,
      ),
    );
  }, []);
  function updateFocus(id: string) {
    setLoadingShow(false);
    const next = id.startsWith("show-") ? id : "";
    if (next === handledFocus.current) return;
    handledFocus.current = next;
    onFocusChange?.(next);
  }
  function inspect(id: string) {
    setTab("Overview");
    onToolChange?.("Overview");
    tourEvent("overview");
    setEventId(id);
    setDetail(true);
    setSamples(!id.startsWith("show-"));
    updateFocus(id);
    window.scrollTo({ top: 0 });
  }

  function navigate(next: Tab, id = eventId) {
    if (tab === next && eventId === id && !detail) return;
    setDetail(false);

    setTab(next);
    onToolChange?.(next);
    setEventId(id);
    updateFocus(next === "Overview" ? "" : id);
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
            <input
              required
              name="password"
              type="password"
              autoComplete="current-password"
            />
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
          {canCreate && (
            <button className={s.primary + " " + s.create} onClick={onCreate}>
              <Plus size={17} /> Create event
            </button>
          )}
          {canSignOut && hasEvents && (
            <button className={s.signout} disabled={busy} onClick={signOut}>
              <LogOut size={15} />
              Sign out
            </button>
          )}
        </div>
        <nav aria-label="Organizer" className={s.tabs}>
          {tabs.map(({ name, icon: Icon }) => (
            <button
              key={name}
              aria-pressed={tab === name}
              onClick={() => navigate(name)}
            >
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
      {!current &&
        !error &&
        (hasEvents &&
        !loadingShow &&
        detail &&
        !stats.some((row) => row.eventId === eventId) ? (
          <div className={s.panel}>
            <p>
              This organizer link is private to the browser that published the
              event.
            </p>
            <button className={s.back} onClick={() => navigate("Overview", "")}>
              <ArrowLeft size={16} />
              All events
            </button>
          </div>
        ) : (
          <p role="status">Loading events…</p>
        ))}
      {current &&
        (tab === "Overview" ? (
          detail ? (
            <Breakdown
              key={current.eventId}
              event={current}
              navigate={navigate}
              back={() => navigate("Overview")}
              refresh={refresh}
              onBook={onBook}
            />
          ) : (
            <>
              <div className={s.scope}>
                {owned.length ? (
                  <>
                    <button
                      aria-pressed={!showSamples}
                      onClick={() => {
                        setSamples(false);
                        setEventId(owned[0].eventId);
                      }}
                    >
                      My events <span>{owned.length}</span>
                    </button>
                    {!!examples.length && (
                      <button
                        aria-pressed={showSamples}
                        onClick={() => {
                          setSamples(true);
                          setEventId(examples[0]?.eventId ?? "");
                        }}
                      >
                        Sample events <span>{examples.length}</span>
                      </button>
                    )}
                  </>
                ) : (
                  <p>
                    <b>Sample events</b> ·{" "}
                    {canCreate
                      ? "Create an event to share a live seating map and track your own sales."
                      : "Revenue and attendance include sample orders."}
                  </p>
                )}
              </div>
              {showSamples && examples.length ? (
                <Overview
                  events={examples}
                  navigate={navigate}
                  inspect={inspect}
                />
              ) : (
                <OwnedShows events={owned} inspect={inspect} />
              )}
            </>
          )
        ) : (
          <>
            <div className={s.toolbar}>
              <img src={current.show.image} alt="" />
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
              <button
                className={s.back}
                onClick={() => inspect(current.eventId)}
              >
                <BarChart3 size={16} />
                Event stats
              </button>
            </div>
            {tab === "Venue builder" ? (
              <Builder
                key={current.eventId}
                event={current}
                refresh={refresh}
              />
            ) : (
              <Scanner
                key={current.eventId + (walletTicket?.id ?? "")}
                event={current}
                refresh={refresh}
                demo={demo}
                wallet={wallet}
                markAdmitted={markAdmitted}
                selection={
                  walletTicket?.eventId === current.eventId
                    ? walletTicket
                    : undefined
                }
                onPick={(item) => {
                  setWalletTicket(item);
                  if (item) navigate("Check-in", item.eventId);
                }}
                onBook={() => onBook(current.show)}
              />
            )}
          </>
        ))}
    </main>
  );
}

type Metric = "revenue" | "sold" | "checkedIn" | "available";
type Section = {
  section: string;
  sold: number;
  checkedIn: number;
  held: number;
  revenue: number;
};
type Navigate = (tab: Tab, id: string) => void;
const metrics = {
  revenue: { label: "Gross revenue", icon: CircleDollarSign, color: "#ff693c" },
  sold: { label: "Tickets sold", icon: TicketIcon, color: "#b19aff" },
  checkedIn: { label: "Checked in", icon: Users, color: "#5cd7b5" },
  available: { label: "Available seats", icon: Armchair, color: "#8dc6ff" },
};
const metricKeys = Object.keys(metrics) as Metric[];
const fmt = (metric: Metric, value: number) =>
  metric === "revenue" ? money(value) : value.toLocaleString("en-US");
const available = (event: Pick<Stats, "capacity" | "sold" | "held">) =>
  event.capacity - event.sold - event.held;
const metricValue = (event: EventRow, metric: Metric) =>
  metric === "available" ? available(event) : event[metric];

function useSections(event: EventRow) {
  const [rows, setRows] = useState<Section[]>([]);
  const [error, setError] = useState("");
  // A sale and reversal can replace an order between polls while counts stay
  // identical. A new stats response supplies a fresh blocks array.
  const layoutKey = event.show.published
    ? event.blocks
    : JSON.stringify(event.blocks);
  useEffect(() => {
    let active = true;
    api<Section[]>("sectionStats", { eventId: event.eventId })
      .then((next) => {
        if (active) {
          setRows(next);
          setError("");
        }
      })
      .catch((err) => {
        if (active) setError(message(err));
      });
    return () => {
      active = false;
    };
  }, [event.eventId, event.sold, event.checkedIn, event.held, layoutKey]);
  return { rows, error };
}

function Overview({
  events,
  navigate,
  inspect,
}: {
  events: EventRow[];
  navigate: Navigate;
  inspect: (id: string) => void;
}) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [filter, setFilter] = useState("");
  const [highlight, setHighlight] = useState("");
  const ranked = [...events].sort(
    (a, b) => metricValue(b, metric) - metricValue(a, metric),
  );
  const leader = ranked.find((e) => e.eventId === highlight) ?? ranked[0];
  const sum = (key: Metric) =>
    events.reduce((s, e) => s + metricValue(e, key), 0);
  const held = events.reduce((s, e) => s + e.held, 0);
  const capacity = events.reduce((s, e) => s + e.capacity, 0);
  const details = {
    revenue:
      money(Math.round(sum("revenue") / (sum("sold") || 1))) + " per ticket",
    sold: percent(sum("sold"), capacity) + "% of capacity",
    checkedIn: percent(sum("checkedIn"), sum("sold")) + "% of ticket holders",
    available: held + " on hold",
  };
  const visible = ranked.filter(({ show }) =>
    [show.title, show.venue, show.city].some((t) =>
      t.toLowerCase().includes(filter.trim().toLowerCase()),
    ),
  );
  const color = metrics[metric].color;
  function select(key: Metric) {
    tourEvent("overview");
    setHighlight("");
    setMetric(key);
  }
  return (
    <>
      <div className={s.kpi} aria-label="Compare events by metric">
        {metricKeys.map((key) => {
          const { label, icon: Icon, color } = metrics[key];
          const peak = Math.max(1, ...events.map((e) => metricValue(e, key)));
          return (
            <button
              key={key}
              onClick={() => select(key)}
              aria-pressed={key === metric}
              style={{ "--tint": color } as CSSProperties}
            >
              <span>
                <Icon size={18} />
                {label}
              </span>
              <strong>{fmt(key, sum(key))}</strong>
              <small>{details[key]}</small>
              <div className={s.spark} aria-hidden>
                {events.map((event) => (
                  <i
                    key={event.eventId}
                    style={{
                      height: (100 * metricValue(event, key)) / peak + "%",
                    }}
                  />
                ))}
              </div>
            </button>
          );
        })}
      </div>
      <div className={s.charts}>
        <section className={s.panel}>
          <div className={s.row}>
            <h2>{metrics[metric].label} by event</h2>
            <span className={s.live}>15s updates</span>
          </div>
          <div className={s.chart}>
            {ranked.map((event, i) => {
              const value = metricValue(event, metric);
              return (
                <button
                  key={event.eventId}
                  aria-pressed={leader.eventId === event.eventId}
                  title={event.show.title + " · " + fmt(metric, value)}
                  onClick={() => setHighlight(event.eventId)}
                >
                  <span className={s.rank}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className={s.chartName}>{event.show.title}</span>
                  <span className={s.track}>
                    <i
                      style={{
                        backgroundColor: color,
                        width:
                          (100 * value) /
                            (metricValue(ranked[0], metric) || 1) +
                          "%",
                      }}
                    />
                  </span>
                  <b>{fmt(metric, value)}</b>
                </button>
              );
            })}
          </div>
        </section>
        <section
          className={s.spotlight}
          key={leader.eventId}
          aria-live="polite"
        >
          <div
            className={s.poster}
            style={{
              backgroundImage:
                'linear-gradient(0deg,#18181b,transparent 94%),url("' +
                leader.show.image +
                '")',
            }}
          >
            <h2>{leader.show.title}</h2>
            <span>
              {date.format(new Date(leader.show.date))} · {leader.show.venue}
            </span>
          </div>
          <div className={s.spotDetails}>
            <div className={s.row}>
              <strong>{fmt(metric, metricValue(leader, metric))}</strong>
              <small>{metrics[metric].label}</small>
            </div>
            <div className={s.stacked}>
              <i
                style={{ width: (leader.sold / leader.capacity) * 100 + "%" }}
              />
              <i
                style={{ width: (leader.held / leader.capacity) * 100 + "%" }}
              />
            </div>
            <div className={s.legend}>
              <span>
                <i />
                {leader.sold} sold
              </span>
              <span>
                <i />
                {leader.held} held
              </span>
              <span>
                <i />
                {available(leader)} available
              </span>
            </div>
            <button
              className={s.primary}
              onClick={() => inspect(leader.eventId)}
            >
              Explore event <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </div>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>
            Events <small>{visible.length}</small>
          </h2>
          <label className={s.search}>
            <Search size={16} />
            <input
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Event or venue"
              aria-label="Filter events"
            />
          </label>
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
              {visible.map(({ show, sold, revenue, capacity, checkedIn }) => (
                <tr key={show.id}>
                  <td>
                    <button
                      className={s.event}
                      onClick={() => inspect(show.id)}
                    >
                      <div
                        style={{ backgroundImage: 'url("' + show.image + '")' }}
                      />
                      <div>
                        <b>
                          {show.title} <ChevronRight size={13} />
                        </b>
                        <p>{show.venue}</p>
                      </div>
                    </button>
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
                    <button
                      className={s.secondary}
                      aria-label={"Edit layout for " + show.title}
                      onClick={() => navigate("Venue builder", show.id)}
                    >
                      Layout <LayoutGrid size={14} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!visible.length && (
            <p>
              No events found.{" "}
              <button onClick={() => setFilter("")}>Clear search</button>
            </p>
          )}
        </div>
      </section>
    </>
  );
}

function Breakdown({
  event,
  navigate,
  back,
  refresh,
  onBook,
}: {
  event: EventRow;
  navigate: Navigate;
  back: () => void;
  refresh: () => Promise<void>;
  onBook: (show: Show) => void;
}) {
  const { rows, error } = useSections(event);
  const [selected, setSelected] = useState("");
  const [metric, setMetric] = useState<Metric>("sold");
  const sections = event.blocks.map((block) => {
    const row = rows.find((r) => r.section === block.name);
    const capacity = block.rows * block.cols;
    return {
      ...block,
      capacity,
      held: row?.held ?? 0,
      revenue: row?.revenue ?? 0,
      sold: row?.sold ?? 0,
      checkedIn: row?.checkedIn ?? 0,
    };
  });
  const selectedSection =
    sections.find((b) => b.id === selected) ?? sections[0];
  const amount = (b: typeof selectedSection) =>
    metric === "available" ? available(b) : b[metric];
  const peak = Math.max(1, ...sections.map(amount));
  const activeColor = metrics[metric].color;
  return (
    <>
      <button className={s.back} onClick={back}>
        <ArrowLeft size={16} />
        All events
      </button>
      {event.eventId.startsWith("show-") ? (
        <>
          <HostBanner
            event={event}
            onBook={() => onBook(event.show)}
            edit={() => navigate("Venue builder", event.eventId)}
            scan={() => navigate("Check-in", event.eventId)}
          />
          <ActivityFeed event={event} />
          <GuestList
            event={event}
            refresh={refresh}
            onBook={() => onBook(event.show)}
          />
        </>
      ) : (
        <div
          className={s.banner}
          style={{
            backgroundImage:
              'linear-gradient(90deg,#131215 8%,#131215aa 55%,#13121555),url("' +
              event.show.image +
              '")',
          }}
        >
          <div>
            <h2>{event.show.title}</h2>
            <span>
              {date.format(new Date(event.show.date))} · {event.show.venue} ·{" "}
              {event.show.city}
            </span>
          </div>
          <div className={s.actions}>
            <button
              className={s.secondary}
              onClick={() => navigate("Venue builder", event.eventId)}
            >
              <LayoutGrid size={16} />
              Edit layout
            </button>
            <button
              className={s.primary}
              onClick={() => navigate("Check-in", event.eventId)}
            >
              <ScanLine size={16} />
              Check-in
            </button>
          </div>
        </div>
      )}
      <div className={s.tools}>
        <section className={s.panel}>
          <div className={s.row}>
            <h2>Section performance</h2>
            <label className={s.select}>
              <select
                aria-label="Map metric"
                value={metric}
                onChange={(e) => setMetric(e.target.value as Metric)}
              >
                {metricKeys.map((m) => (
                  <option key={m} value={m}>
                    {metrics[m].label}
                  </option>
                ))}
              </select>
              <ChevronDown size={16} />
            </label>
          </div>
          {error ? (
            <p className={s.error} role="alert">
              {error}
            </p>
          ) : !rows.length ? (
            <p role="status">Loading sections…</p>
          ) : (
            <svg
              className={s.heatmap}
              viewBox="0 0 760 490"
              aria-label={metrics[metric].label + " by section"}
            >
              <Stage />
              {sections.map((b) => {
                const w = width(b) + 21,
                  h = height(b) + 43;
                const number = fmt(metric, amount(b));
                return (
                  <g
                    key={b.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={selectedSection.id === b.id}
                    aria-label={b.name + " " + number}
                    onClick={() => setSelected(b.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelected(b.id);
                      }
                    }}
                    transform={
                      "translate(" + (b.x - 10) + " " + (b.y - 32) + ")"
                    }
                  >
                    <rect
                      width={w}
                      height={h}
                      rx={8}
                      fill={activeColor}
                      fillOpacity={0.12 + (0.58 * amount(b)) / peak}
                      stroke={
                        selectedSection.id === b.id ? "#fff" : "transparent"
                      }
                      strokeWidth="2"
                    />
                    {w > 68 && h > 50 && (
                      <text
                        textAnchor="middle"
                        fill="white"
                        x={w / 2}
                        y={h / 2 - 7}
                        fontSize="14"
                      >
                        {shortName(b.name, w)}
                      </text>
                    )}
                    {w > number.length * 11 && (
                      <text
                        textAnchor="middle"
                        fill="white"
                        x={w / 2}
                        y={h / 2 + (h > 50 ? 18 : 6)}
                        fontSize="19"
                        fontWeight={800}
                      >
                        {number}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          )}
          <div className={s.key}>
            <span>0</span>
            <i
              style={{
                background:
                  "linear-gradient(90deg," +
                  activeColor +
                  "22," +
                  activeColor +
                  "bf)",
              }}
            />
            {fmt(metric, peak)}
            <p>
              Event total <b>{fmt(metric, metricValue(event, metric))}</b>
            </p>
          </div>
        </section>
        <section className={s.panel}>
          <h2>Section details</h2>
          <label className={s.select}>
            <select
              aria-label="Inspect section"
              value={selectedSection.id}
              onChange={(e) => setSelected(e.target.value)}
            >
              {sections.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <ChevronDown size={16} />
          </label>
          {!!rows.length && (
            <div aria-live="polite" className={s.sectionDetails}>
              <strong>{money(selectedSection.revenue)}</strong>
              <p>
                Gross revenue · {money(selectedSection.price)} current price
              </p>
              <hr />
              <div className={s.row}>
                Sold{" "}
                <b>
                  {selectedSection.sold} / {selectedSection.capacity}
                </b>
              </div>
              <div className={s.progress}>
                <div
                  style={{
                    width:
                      percent(selectedSection.sold, selectedSection.capacity) +
                      "%",
                  }}
                />
              </div>
              <div className={s.row}>
                Checked in{" "}
                <b>
                  {selectedSection.checkedIn} / {selectedSection.sold}
                </b>
              </div>
              <div className={s.progress}>
                <div
                  style={{
                    background: "#65dfb8",
                    width:
                      percent(selectedSection.checkedIn, selectedSection.sold) +
                      "%",
                  }}
                />
              </div>
              <hr />
              <div className={s.row}>
                On hold <b>{selectedSection.held}</b>
              </div>
              <div className={s.row}>
                Available <b>{available(selectedSection)}</b>
              </div>
            </div>
          )}
        </section>
      </div>
    </>
  );
}

function Stage() {
  return (
    <g aria-hidden>
      <path
        d="M180 50Q380 -12 580 50L564 62Q380 21 196 62Z"
        fill="#ff653d"
        opacity=".14"
      />
      <path
        d="M180 50Q380 -12 580 50"
        fill="none"
        stroke="#ff8966"
        strokeWidth="3"
      />
      <text
        x="380"
        y="49"
        textAnchor="middle"
        fill="#ffd2c1"
        fontSize="14"
        fontWeight="700"
        letterSpacing="5"
      >
        STAGE
      </text>
    </g>
  );
}
function shortName(name: string, w: number) {
  return name.length * 8 > w - 6
    ? name.slice(0, Math.max(1, Math.floor((w - 14) / 8))) + "…"
    : name;
}

type ToolProps = { event: EventRow; refresh: () => Promise<void> };

function readQR(
  source: HTMLVideoElement | ImageBitmap,
  canvas: HTMLCanvasElement,
  decode: typeof import("jsqr").default,
) {
  const width =
    source instanceof HTMLVideoElement ? source.videoWidth : source.width;
  const height =
    source instanceof HTMLVideoElement ? source.videoHeight : source.height;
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

type ScannerProps = ToolProps & {
  demo: boolean;
  selection?: Ticket;
  wallet?: Ticket[];
  onPick: (ticket?: Ticket) => void;
  onBook: () => void;
  markAdmitted: (id: string) => void;
};
const duplicateMessage = "Ticket already checked in.";

function Scanner({
  event,
  refresh,
  demo,
  wallet,
  selection,
  onPick,
  onBook,
  markAdmitted,
}: ScannerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const [running, setRunning] = useState(false);
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState(selection?.id ?? "");
  const [lastAttempt, setLastAttempt] = useState("");
  const [recent, setRecent] = useState<
    { seat: Ticket["seat"]; time: string }[]
  >([]);
  const mounted = useRef(false);
  const checking = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!running) return;
    const pause = () => {
      if (document.hidden) setRunning(false);
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, [running]);
  const { eventId, sold, checkedIn, show } = event;
  const options =
    selection && !wallet?.some((t) => t.id === selection.id)
      ? [selection, ...(wallet ?? [])]
      : wallet;
  const pass = options?.find((t) => t.id === selection?.id);
  const duplicate = error === duplicateMessage;
  const selectedUsed =
    pass?.checkedIn ||
    (!!pass &&
      (ticket?.id === pass.id || (lastAttempt === pass.id && duplicate)));

  const checkIn = useCallback(
    async (ticketId: string) => {
      if (!mounted.current || checking.current || !ticketId.trim()) return;
      checking.current = true;
      setLastAttempt(ticketId.trim());
      setTicket(null);
      setError("");
      setBusy(true);
      try {
        const result = await api<Ticket>("checkIn", {
          ticketId: ticketId.trim(),
          eventId,
        });
        setTicket(result);
        markAdmitted(result.id);
        tourEvent("admitted");
        setRecent((prev) =>
          [
            {
              seat: result.seat,
              time: new Date().toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
              }),
            },
            ...prev,
          ].slice(0, 4),
        );
        setManual("");
        void refresh();
      } catch (err) {
        setError(message(err));
        if (message(err) === duplicateMessage) {
          markAdmitted(ticketId.trim());
          void refresh();
          tourEvent("duplicate");
        }
      } finally {
        setBusy(false);
        checking.current = false;
      }
    },
    [eventId, refresh, markAdmitted],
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
      setError(
        "Camera unavailable. Allow camera access over HTTPS or localhost, or upload an image.",
      );
    };
    async function start() {
      const { default: decode } = await import("jsqr");
      if (cancelled) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream
        .getVideoTracks()[0]
        ?.addEventListener("ended", fail, { once: true });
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
    <>
      {demo && options && (
        <div className={s.practice}>
          {options.length ? (
            <>
              <div className={s.passSelector}>
                <label htmlFor="wallet-ticket">
                  <TicketIcon size={16} />
                  Use a wallet ticket
                </label>
                <div className={s.select}>
                  <select
                    id="wallet-ticket"
                    value={pass?.id ?? ""}
                    disabled={busy || running}
                    onChange={(e) =>
                      onPick(options.find((t) => t.id === e.target.value))
                    }
                  >
                    <option value="">
                      Select a pass for camera-free check-in
                    </option>
                    {options.map((t) => {
                      const title =
                        t.show?.title ??
                        demoShows.find((item) => item.id === t.eventId)?.title;
                      return (
                        <option key={t.id} value={t.id}>
                          {title} · {t.seat.section} {t.seat.row}
                          {t.seat.number}
                          {t.checkedIn ? " · Used" : ""}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown size={16} />
                </div>
              </div>
              {pass && (
                <>
                  <p role="status">
                    {lastAttempt === pass.id && duplicate
                      ? "Duplicate blocked. Attendance didn’t increase."
                      : selectedUsed
                        ? "This pass has been used. Submit it again to test duplicate protection."
                        : "Check in once, then try the same pass again. Only the first scan counts."}
                  </p>
                  <button
                    type="button"
                    className={selectedUsed ? s.secondary : s.primary}
                    disabled={busy || running}
                    onClick={() => void checkIn(pass.id)}
                  >
                    {selectedUsed ? (
                      <RefreshCw size={16} />
                    ) : (
                      <Check size={17} />
                    )}
                    {busy
                      ? "Verifying…"
                      : selectedUsed
                        ? "Try duplicate"
                        : "Check in"}
                  </button>
                </>
              )}
            </>
          ) : (
            <>
              <div>
                <strong>No camera needed</strong>
                <p>
                  Book a seat and confirm a demo order, then choose Try check-in
                  in My tickets.
                </p>
              </div>
              <button
                type="button"
                className={s.secondary}
                disabled={running || busy}
                onClick={onBook}
              >
                Get a demo ticket <ArrowRight size={15} />
              </button>
            </>
          )}
        </div>
      )}
      <div className={s.tools}>
        <section className={s.panel}>
          <div className={s.row}>
            <h2>{show.title}</h2>
            <small>{date.format(new Date(show.date))}</small>
          </div>
          <div
            className={s.camera}
            data-state={ticket ? "accepted" : error ? "error" : "ready"}
          >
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
                  {ticket.seat.section} · Row {ticket.seat.row} · Seat{" "}
                  {ticket.seat.number}
                </b>
              </div>
            ) : error ? (
              <div className={s.rejected} role="alert">
                <CircleAlert size={52} />
                <h2>
                  {error.startsWith("Camera")
                    ? "Camera unavailable"
                    : duplicate
                      ? "Duplicate blocked"
                      : "Check-in failed"}
                </h2>
                <p>
                  {error.startsWith("Camera")
                    ? "Allow camera access on HTTPS or localhost, or upload a QR image."
                    : duplicate
                      ? "Ticket already checked in. No second entry was recorded."
                      : error}
                </p>
                <button
                  className={s.secondary}
                  onClick={() => {
                    setError("");
                    setManual("");
                  }}
                >
                  Try again
                </button>
              </div>
            ) : (
              <div role="status">
                <ScanLine size={54} />
                <h2>
                  {busy
                    ? "Verifying ticket…"
                    : pass
                      ? "Wallet ticket selected"
                      : "Scan a ticket"}
                </h2>
                <p>
                  {pass
                    ? `${pass.seat.section} · Row ${pass.seat.row} · Seat ${pass.seat.number}`
                    : "Scanning a valid code checks the guest in."}
                </p>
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
              {running ? "Stop camera" : "Start camera"}
            </button>
            <button
              className={s.secondary}
              disabled={running || busy}
              onClick={() => upload.current?.click()}
            >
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
          {recent.length > 0 && (
            <div className={s.recent}>
              <h3>Recent check-ins on this device</h3>
              {recent.map(({ seat, time }) => (
                <div className={s.row} key={seat.id}>
                  <span>
                    <Check size={16} /> {seat.section} · {seat.row}
                    {seat.number}
                  </span>
                  <small>{time}</small>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className={s.panel}>
          <div className={s.row}>
            <h2>Attendance</h2>
            <strong>{percent(checkedIn, sold)}%</strong>
          </div>
          <div className={s.attendance}>
            <strong>{checkedIn}</strong> of {sold} checked in
          </div>
          <div className={s.progress}>
            <div
              style={{
                background: "#6ad7b1",
                width: percent(checkedIn, sold) + "%",
              }}
            />
          </div>
          <p>{sold - checkedIn} ticket holders remaining</p>
          <hr />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (running || busy) return;
              void checkIn(manual);
            }}
          >
            <h2>Manual check-in</h2>
            <label>
              Ticket ID
              <input
                disabled={running || busy}
                autoComplete="off"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
                placeholder="Paste ticket ID"
                required
              />
            </label>
            <button
              className={s.secondary}
              disabled={running || busy || !manual.trim()}
            >
              <Check size={17} />
              {demo && pass ? "Submit ticket ID" : "Check in"}
            </button>
          </form>
        </section>
      </div>
    </>
  );
}

const pitch = 23;
const width = (b: Block) => pitch * (b.cols - 1);
const height = (b: Block) => pitch * (b.rows - 1);
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Math.round(n)));
function position(b: Block, x: number, y: number) {
  return {
    ...b,
    x: clamp(x, 25, 735 - width(b)),
    y: clamp(y, 94, 465 - height(b)),
  };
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

function addBlock(blocks: Block[], price: number): Block | null {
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
  // A free rectangle can always move up and left until it touches the
  // boundary or another block. Check those edges exactly, even in tight aisles.
  const xs = [
    ...new Set([25, ...blocks.map((b) => b.x + width(b) + pitch)]),
  ].sort((a, b) => a - b);
  const ys = [
    ...new Set([94, ...blocks.map((b) => b.y + height(b) + pitch * 2)]),
  ].sort((a, b) => a - b);
  for (const [rows, cols] of [
    [2, 3],
    [2, 2],
    [1, 3],
    [1, 2],
    [2, 1],
    [1, 1],
  ]) {
    for (const y of ys) {
      for (const x of xs) {
        const candidate = { ...newBlock, rows, cols, x, y };
        if (x + width(candidate) > 735 || y + height(candidate) > 465) continue;
        if (!blocks.some((b) => overlaps(candidate, b))) return candidate;
      }
    }
  }
  return null;
}

function draftKey(id: string) {
  return "encore:layout:" + id;
}
function clearDraft(id: string) {
  try {
    sessionStorage.removeItem(draftKey(id));
  } catch {}
}
type Change = { blocks: Block[]; selected: string };
type Draft = Change & { base: string };
function loadDraft(id: string): Draft | null {
  try {
    const value = JSON.parse(
      sessionStorage.getItem(draftKey(id)) || "null",
    ) as Draft | null;
    if (
      !value ||
      !Array.isArray(value.blocks) ||
      !value.blocks.length ||
      value.blocks.length > 16 ||
      value.blocks.some(
        (b) =>
          typeof b?.name !== "string" ||
          !Number.isInteger(b.rows) ||
          !Number.isInteger(b.cols) ||
          b.cols < 0 ||
          b.rows < 0 ||
          b.rows > 17 ||
          b.cols > 28,
      )
    )
      return null;
    return value;
  } catch {
    return null;
  }
}

function Builder({ event, refresh }: ToolProps) {
  const [restored] = useState(() => loadDraft(event.eventId));
  const [draft, setDraft] = useState<Block[] | null>(restored?.blocks ?? null);
  const [selected, setSelected] = useState(
    restored?.selected ?? event.blocks[0].id,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [deleted, setDeleted] = useState("");
  const [past, setPast] = useState<Change[]>([]);
  const [future, setFuture] = useState<Change[]>([]);
  const [zoom, setZoom] = useState(1);
  const { rows } = useSections(event);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    start: Block;
    x: number;
    y: number;
    scale: number;
    moved: boolean;
  } | null>(null);
  const serverLayout = JSON.stringify(event.blocks);
  const baseline = useRef(restored?.base ?? serverLayout);
  const blocks = draft ?? event.blocks;
  const block = blocks.find((b) => b.id === selected) ?? blocks[0];
  const capacity = blocks.reduce((sum, b) => sum + b.rows * b.cols, 0);
  const conflicts = blocks.filter((a) => blocks.some((b) => overlaps(a, b)));
  const initialName = event.blocks.find((b) => b.id === block.id)?.name;
  const sales = rows.find((r) => r.section === initialName)?.sold ?? 0;
  const issue =
    draft && baseline.current !== serverLayout
      ? "The live layout changed. Reset to load the new layout before editing."
      : event.held
        ? "Publishing is paused while guests have active seat holds."
        : event.show.published &&
            (capacity > 300 || blocks.some((b) => b.price > 500))
          ? "Published events allow up to 300 seats at $500 each."
          : conflicts.length
            ? "Separate " +
              conflicts.map((b) => b.name || "Untitled").join(" and ") +
              " to leave space for seats and labels."
            : blocks.some(
                  (b) => !b.name.trim() || !b.price || !b.cols || !b.rows,
                )
              ? "Complete all section fields."
              : new Set(blocks.map((b) => b.name.trim().toLowerCase())).size <
                  blocks.length
                ? "Section names must be unique."
                : "";

  useEffect(() => {
    if (!draft) return;

    try {
      sessionStorage.setItem(
        draftKey(event.eventId),
        JSON.stringify({ blocks: draft, selected, base: baseline.current }),
      );
    } catch {
      function warn(e: BeforeUnloadEvent) {
        e.preventDefault();
        e.returnValue = true;
      }
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    }
  }, [draft, selected, event.eventId]);

  function apply(next: Block[], id: string) {
    setDeleted("");
    const changed = JSON.stringify(next) !== serverLayout;
    if (!draft) baseline.current = serverLayout;
    setDraft(changed ? next : null);
    if (!changed) clearDraft(event.eventId);

    setSelected(id);
    setSaved(false);
    setError("");
  }
  function edit(next: Block[], id = block.id, remember = true) {
    if (busy || JSON.stringify(blocks) === JSON.stringify(next)) return;
    if (remember) tourEvent("edited");
    if (remember)
      setPast((history) => [
        ...history.slice(-49),
        { blocks, selected: block.id },
      ]);
    setFuture([]);
    apply(next, id);
  }
  function jump(undo: boolean) {
    const from = undo ? past : future;
    const step = from.at(-1);
    if (!step || busy) return;
    const current = { blocks, selected: block.id };
    if (undo) {
      setPast(past.slice(0, -1));
      setFuture([...future, current]);
    } else {
      setFuture(future.slice(0, -1));
      setPast([...past, current]);
    }
    apply(step.blocks, step.selected);
  }
  function reset() {
    if (!draft || busy) return;
    setPast([]);
    setFuture([]);
    baseline.current = serverLayout;
    apply(event.blocks, event.blocks[0].id);
  }
  function update(change: Partial<Block>, base = block, remember = true) {
    const next = { ...base, ...change };
    edit(
      blocks.map((b) =>
        b.id === base.id ? position(next, next.x, next.y) : b,
      ),
      base.id,
      remember,
    );
  }
  function move(e: PointerEvent<SVGGElement>) {
    const origin = drag.current;
    if (
      !origin ||
      !e.currentTarget.hasPointerCapture(e.pointerId) ||
      origin.start.id !== e.currentTarget.dataset.block
    )
      return;
    const dx = e.clientX - origin.x,
      dy = e.clientY - origin.y;
    if (!origin.moved && Math.hypot(dx, dy) < 3) return;
    let x = origin.start.x + dx * origin.scale,
      y = origin.start.y + dy * origin.scale;
    if (!e.altKey) {
      const other = blocks.filter((b) => b.id !== origin.start.id);
      x = other.find((b) => Math.abs(b.x - x) < 5)?.x ?? x;
      y = other.find((b) => Math.abs(b.y - y) < 5)?.y ?? y;
    }
    const next = position(origin.start, x, y);
    if (block.x === next.x && block.y === next.y) return;
    update(next, origin.start, !origin.moved);
    origin.moved = true;
  }
  async function publish() {
    if (!draft || issue || busy) return;
    setBusy(true);
    setError("");
    try {
      await api("layout", {
        eventId: event.eventId,
        blocks: blocks.map((b) => ({ ...b, name: b.name.trim() })),
      });
      await refresh();
      setDraft(null);
      clearDraft(event.eventId);
      setPast([]);
      setFuture([]);
      setDeleted("");
      setSaved(true);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  const lockedReason = sales
    ? "Sold seats prevent deletion"
    : blocks.length === 1
      ? "Keep one section"
      : "";
  function removeSection() {
    if (busy || lockedReason) return;
    const next = blocks.filter((b) => b.id !== block.id);
    edit(next, next[Math.max(0, blocks.indexOf(block) - 1)].id);
    setDeleted(block.name || "Untitled");
  }
  function changeZoom(value: number) {
    setZoom(value);
    requestAnimationFrame(() => {
      const pane = viewport.current;
      if (!pane) return;
      pane.scrollTo({
        left:
          ((block.x + width(block) / 2) / 760) * pane.scrollWidth -
          pane.clientWidth / 2,
        top:
          ((block.y + height(block) / 2) / 490) * pane.scrollHeight -
          pane.clientHeight / 2,
      });
    });
  }
  return (
    <div
      className={s.tools + " " + s.builder}
      onKeyDown={(e) => {
        if (
          e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLSelectElement
        )
          return;
        if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          jump(!e.shiftKey);
        }
      }}
    >
      <section className={s.panel}>
        <div className={s.row}>
          <h2>
            {capacity} seats <small>· {blocks.length} sections</small>
          </h2>
          <button
            className={s.secondary}
            disabled={busy || blocks.length >= 16}
            onClick={() => {
              const item = addBlock(blocks, block.price || event.show.price);
              if (!item) {
                setSaved(false);
                setError(
                  "No space for another section. Move or resize existing sections.",
                );
                return;
              }
              edit([...blocks, item], item.id);
              setZoom(1);
            }}
          >
            <Plus size={16} />
            Add section
          </button>
        </div>
        <div className={s.manage}>
          <div>
            <small>Selected section</small>
            <strong>{block.name || "Untitled"}</strong>
          </div>
          <div>
            <button
              className={s.delete}
              disabled={busy || !!lockedReason}
              onClick={removeSection}
            >
              <Trash2 size={15} /> Delete section
            </button>
            {lockedReason && <small>{lockedReason}</small>}
          </div>
        </div>
        {deleted && (
          <div role="status" className={s.undoNotice}>
            <span>{deleted} removed</span>
            <button onClick={() => jump(true)}>
              <Undo2 size={15} />
              Undo deletion
            </button>
          </div>
        )}
        <div className={s.viewport} ref={viewport}>
          <svg
            className={s.canvas}
            style={{ width: zoom * 100 + "%" }}
            viewBox="0 0 760 490"
            aria-label="Venue layout"
          >
            <Stage />
            {blocks.map((b) => {
              const w = Math.max(0, width(b)),
                h = Math.max(0, height(b));
              const color = conflicts.includes(b)
                ? "#ff658c"
                : b === block
                  ? "#ff693e"
                  : "#a1a1b7";
              const short = w < 65;
              return (
                <g
                  key={b.id}
                  data-block={b.id}
                  transform={`translate(${b.x} ${b.y})`}
                  tabIndex={0}
                  role="button"
                  aria-pressed={b === block}
                  aria-label={b.name}
                  onFocus={() => setSelected(b.id)}
                  onKeyDown={(e) => {
                    if (
                      (e.key === "Delete" || e.key === "Backspace") &&
                      block.id === b.id
                    ) {
                      e.preventDefault();
                      if (!e.repeat) removeSection();
                      return;
                    }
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
                      moved: false,
                    };
                    setSelected(b.id);
                  }}
                  onPointerMove={move}
                  onLostPointerCapture={() => {
                    drag.current = null;
                  }}
                >
                  <title>
                    {b.name} · {money(b.price)}
                  </title>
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
                  <text
                    x={w / 2}
                    y={-18}
                    fill={color}
                    textAnchor="middle"
                    fontWeight={700}
                    fontSize="12"
                  >
                    {short
                      ? String(blocks.indexOf(b) + 1).padStart(2, "0")
                      : shortName(b.name, w + 18)}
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
        </div>
        <div className={s.row}>
          <div className={s.history}>
            <button
              aria-label="Undo"
              title="Undo"
              disabled={!past.length || busy}
              onClick={() => jump(true)}
            >
              <Undo2 size={16} />
            </button>
            <button
              aria-label="Redo"
              title="Redo"
              disabled={!future.length || busy}
              onClick={() => jump(false)}
            >
              <Redo2 size={16} />
            </button>
          </div>
          <div className={s.history}>
            <button
              aria-label="Zoom out"
              disabled={zoom <= 1}
              onClick={() => changeZoom(zoom - 0.5)}
            >
              <Minus size={16} />
            </button>
            <button aria-label="Fit venue" onClick={() => changeZoom(1)}>
              <Expand size={14} />
              {zoom * 100}%
            </button>
            <button
              aria-label="Zoom in"
              disabled={zoom >= 3}
              onClick={() => changeZoom(zoom + 0.5)}
            >
              <Plus size={16} />
            </button>
          </div>
        </div>
        <div className={s.coords}>
          <span>
            <Move size={15} />
            {String(blocks.indexOf(block) + 1).padStart(2, "0")} ·{" "}
            {block.name || "Untitled"}
          </span>
          <div className={s.xy}>
            {(["x", "y"] as const).map((axis) => (
              <label key={block.id + axis + block[axis]}>
                {axis.toUpperCase()}
                <input
                  type="number"
                  inputMode="numeric"
                  aria-label={axis.toUpperCase() + " position"}
                  defaultValue={block[axis]}
                  disabled={busy}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                    if (e.key === "Escape") {
                      e.currentTarget.value = String(block[axis]);
                      e.currentTarget.blur();
                    }
                  }}
                  onBlur={(e) => {
                    const input = e.currentTarget;
                    const value =
                      input.value === "" ? block[axis] : Number(input.value);
                    const next = position(
                      block,
                      axis === "x" ? value : block.x,
                      axis === "y" ? value : block.y,
                    );
                    input.value = String(next[axis]);
                    if (next[axis] !== block[axis]) update(next);
                  }}
                />
              </label>
            ))}
          </div>
        </div>
        <div className={s.hint}>
          Drag or use arrow keys to move. Press Delete to remove the selected
          section.
        </div>
      </section>
      <section className={s.panel}>
        <div className={s.row}>
          <h2>Section settings</h2>
        </div>
        <label className={s.select}>
          <select
            aria-label="Select section"
            value={block.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {blocks.map((b) => (
              <option key={b.id} value={b.id}>
                {String(blocks.indexOf(b) + 1).padStart(2, "0")} ·{" "}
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
            {sales ? "Name · Locked after first sale" : "Name"}
            <input
              required
              disabled={busy || sales > 0}
              maxLength={24}
              value={block.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <div className={s.fields}>
            {(["rows", "cols", "price"] as const).map((field) => {
              const max = {
                rows: 17,
                cols: 28,
                price: event.show.published ? 500 : 10000,
              }[field];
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
                    onChange={(e) =>
                      update({ [field]: clamp(+e.target.value, 0, max) })
                    }
                  />
                </label>
              );
            })}
          </div>
          <p>
            {sales > 0 ? sales + " sold · " : ""}
            {block.rows * block.cols} seats ·{" "}
            {money(block.rows * block.cols * block.price)} at capacity
          </p>
          <hr />
          <div className={s.publish}>
            <button className={s.primary} disabled={busy || !draft || !!issue}>
              {busy ? "Publishing…" : "Publish layout"}
            </button>
            <button
              type="button"
              className={s.secondary}
              disabled={busy || !draft}
              onClick={reset}
            >
              <RefreshCw size={14} />
              Reset changes
            </button>
          </div>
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
          {draft && !issue && !error && (
            <p role="status">Unpublished changes · Saved in this tab</p>
          )}
        </form>
      </section>
    </div>
  );
}
