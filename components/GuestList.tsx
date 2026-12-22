"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  CircleCheck,
  LockKeyhole,
  LockKeyholeOpen,
  Undo2,
  CircleAlert,
  Copy,
  DoorOpen,
  ExternalLink,
  LayoutGrid,
  QrCode,
  ScanLine,
  Search,
  Ticket as TicketIcon,
  X,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api } from "@/lib/api";
import type { Activity, Guest, Show, Stats, Ticket } from "@/lib/types";
import { formatDate } from "@/lib/shows";
import { Overlay } from "./ShowDetails";
import s from "./Organizer.module.css";

type EventRow = Stats & { show: Show };
const money = (n: number) => "$" + n.toLocaleString("en-US");
const when = (show: Show) =>
  formatDate(show, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const seatName = ({ seat }: Guest) =>
  seat.section + " · " + seat.row + seat.number;

export function OwnedShows({
  events,
  inspect,
}: {
  events: EventRow[];
  inspect: (id: string) => void;
}) {
  return (
    <section className={s.ownGrid} aria-label="Published events">
      {events.map(({ show, revenue, sold, capacity, checkedIn }) => (
        <button
          key={show.id}
          onClick={() => inspect(show.id)}
          className={s.ownCard}
        >
          <img src={show.image} alt="" />
          <span className={s.ownInfo}>
            <b>{show.title}</b>
            <small>
              {when(show)} · {show.venue}
            </small>
          </span>
          <span className={s.ownNumbers}>
            <span>
              <b>{money(revenue)}</b>
              <small>Revenue</small>
            </span>
            <span>
              <b>
                {sold} / {capacity}
              </b>
              <small>Sold</small>
            </span>
            <span>
              <b>{checkedIn}</b>
              <small>Checked in</small>
            </span>
          </span>
          <ArrowRight size={18} />
        </button>
      ))}
    </section>
  );
}

export function HostBanner({
  event,
  onBook,
  edit,
  scan,
}: {
  event: EventRow;
  onBook: () => void;
  edit: () => void;
  scan: () => void;
}) {
  const { show, revenue, sold, capacity, held, checkedIn } = event;
  const [qr, setQr] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const url =
    typeof window === "undefined" ? "" : location.origin + "/?event=" + show.id;
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2200);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManual(true);
    }
  }
  const copy = (
    <button className={s.secondary} onClick={copyLink}>
      {copied ? <Check size={16} /> : <Copy size={16} />}
      {copied ? "Copied" : "Copy link"}
    </button>
  );
  const manualUrl = manual && (
    <input
      aria-label="Guest link"
      readOnly
      value={url}
      onFocus={(e) => e.target.select()}
    />
  );
  return (
    <section className={s.host}>
      <div
        className={s.hostPoster}
        style={{
          backgroundImage:
            'linear-gradient(90deg,#111114 0%, #14141899 60%,#11111422 100%),linear-gradient(0deg,#18181b 0%,transparent 70%),url("' +
            show.image +
            '")',
        }}
      >
        <div className={s.publicState}>
          <i />
          Published · Anyone with the link
        </div>
        <h2>{show.title}</h2>
        <span>
          {when(show)} · {show.venue} · {show.city}
        </span>
        <div className={s.shareRow}>
          {copy}
          <button className={s.secondary} onClick={() => setQr(true)}>
            <QrCode size={16} />
            Share QR
          </button>
          <button className={s.secondary} onClick={edit}>
            <LayoutGrid size={16} />
            Edit layout
          </button>
        </div>
        {manualUrl}
      </div>
      <div className={s.tryShow}>
        <h3>Try a live booking</h3>
        <p>
          Open a guest window, then click Buy tickets here. Select the same seat
          in both windows and reserve it in one to watch the other update.
        </p>
        <div className={s.shareRow}>
          <button className={s.primary} onClick={onBook}>
            <TicketIcon size={16} />
            Buy tickets
          </button>
          <a
            href={"/?show=" + show.id + "&guest=1"}
            target="_blank"
            rel="noopener"
          >
            Open guest window <ExternalLink size={15} />
          </a>
        </div>
      </div>
      <div className={s.hostTotals}>
        {[
          [money(revenue), "Revenue"],
          [sold + " / " + capacity, "Tickets sold"],
          [held, "On hold"],
          [checkedIn, "Checked in"],
        ].map(([value, label]) => (
          <div key={label}>
            <small>{label}</small>
            <strong>{value}</strong>
          </div>
        ))}
        <button className={s.secondary} onClick={scan}>
          <ScanLine size={16} />
          Scan tickets
        </button>
      </div>
      {qr && (
        <Overlay
          className={s.shareSheet}
          title="Share event"
          close={() => setQr(false)}
        >
          <div>
            <div className={s.row}>
              <h2>Share event</h2>
              <button aria-label="Close QR" onClick={() => setQr(false)}>
                <X size={20} />
              </button>
            </div>
            <QRCodeSVG
              value={url}
              size={216}
              marginSize={4}
              title="Event link QR code"
            />
            <h3>{show.title}</h3>
            <p>Scan to open the ticket page on another device.</p>
            {copy}
            {manualUrl}
          </div>
        </Overlay>
      )}
    </section>
  );
}

export function GuestList({
  event,
  refresh,
  onBook,
}: {
  event: EventRow;
  refresh: () => Promise<void>;
  onBook: () => void;
}) {
  const { eventId, sold, checkedIn } = event;
  const [guests, setGuests] = useState<Guest[]>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ message: string; ok: boolean }>();
  const [pending, setPending] = useState("");
  const [filter, setFilter] = useState("");
  const [arrivals, setArrivals] = useState(false);
  const [limit, setLimit] = useState(6);
  const latest = useRef(0);
  const load = useCallback(async () => {
    const id = ++latest.current;
    try {
      const rows = await api<Guest[]>("guests", { eventId });
      if (latest.current !== id) return;
      setGuests(rows);
      setError("");
    } catch (e) {
      if (latest.current === id)
        setError(e instanceof Error ? e.message : "Could not load guests.");
    }
  }, [eventId]);
  useEffect(() => {
    void load();
    return () => {
      latest.current++;
    };
    // Refresh for every authoritative stats snapshot, even if a cancellation
    // and a new sale left the total number of tickets unchanged.
  }, [load, sold, checkedIn, event.blocks]);
  async function checkIn(guest: Guest) {
    if (pending) return;
    setPending(guest.id);
    setNotice(undefined);
    try {
      await api<Ticket>("checkIn", { eventId, ticketId: guest.id });
      setGuests((prev) =>
        prev?.map((g) => (g.id === guest.id ? { ...g, checkedIn: true } : g)),
      );
      setNotice({ ok: true, message: seatName(guest) + " checked in" });
    } catch (e) {
      setNotice({
        ok: false,
        message:
          e instanceof Error ? e.message : "Could not check in this ticket.",
      });
      void load();
    } finally {
      setPending("");
      void refresh();
    }
  }
  const normalized = filter
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
  const matches = guests?.filter(
    (g) =>
      (!arrivals || !g.checkedIn) &&
      [seatName(g), g.id, g.order].some((v) =>
        v
          .toLowerCase()
          .replace(/[^\p{L}\p{N}]/gu, "")
          .includes(normalized),
      ),
  );
  return (
    <section className={s.panel + " " + s.guestPanel}>
      <div className={s.guestHead}>
        <div className={s.row}>
          <h2>
            Guest list <small>{sold}</small>
          </h2>
          <span className={s.live}>Live</span>
        </div>
        {sold > 0 && (
          <div className={s.guestTools}>
            <button
              className={s.secondary}
              aria-pressed={arrivals}
              onClick={() => {
                setArrivals(!arrivals);
                setLimit(6);
              }}
            >
              Not checked in
            </button>
            <label className={s.search}>
              <Search size={16} />
              <input
                aria-label="Search guests"
                type="search"
                placeholder="Seat, order or ticket ID"
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setLimit(6);
                }}
              />
            </label>
          </div>
        )}
      </div>
      {notice && (
        <p className={notice.ok ? s.success : s.error} role="status">
          {notice.ok ? <Check size={16} /> : <CircleAlert size={16} />}
          {notice.message}
        </p>
      )}
      {error ? (
        <p role="alert" className={s.error}>
          {error}
          <button onClick={load}>Retry</button>
        </p>
      ) : !matches ? (
        <p role="status">Loading guests…</p>
      ) : !guests?.length ? (
        <div className={s.noGuests}>
          <DoorOpen size={24} />
          <p>
            Complete a demo order and check your guests in here. No camera
            needed.
          </p>
          <button onClick={onBook}>
            Make a booking <ArrowRight size={15} />
          </button>
        </div>
      ) : !matches.length ? (
        <p>
          No matching tickets.{" "}
          <button
            onClick={() => {
              setArrivals(false);
              setFilter("");
            }}
          >
            Show all guests
          </button>
        </p>
      ) : (
        <div className={s.guests}>
          {matches.slice(0, limit).map((g) => (
            <div key={g.id} className={s.guest}>
              <div>
                <strong>{seatName(g)}</strong>
                <small>Ticket {g.id.slice(0, 8).toUpperCase()}</small>
              </div>
              <div>
                <strong>#{g.order.slice(0, 8).toUpperCase()}</strong>
                <small>Order</small>
              </div>
              <div>
                <strong>{money(g.seat.price)}</strong>
                <small>
                  {new Date(g.purchasedAt).toLocaleTimeString("en-US", {
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </small>
              </div>
              {g.checkedIn ? (
                <span className={s.success}>
                  <Check size={15} />
                  Checked in
                </span>
              ) : (
                <button
                  className={s.secondary}
                  disabled={!!pending}
                  onClick={() => checkIn(g)}
                  aria-label={"Check in " + seatName(g)}
                >
                  {pending === g.id ? "Checking…" : "Check in"}
                </button>
              )}
            </div>
          ))}
          {matches.length > limit && (
            <button className={s.more} onClick={() => setLimit(limit + 12)}>
              Show more guests ({matches.length - limit})
            </button>
          )}
        </div>
      )}
    </section>
  );
}

const states = {
  held: { label: "New hold", icon: LockKeyhole, color: "#ffc285" },
  released: { label: "Hold released", icon: LockKeyholeOpen, color: "#afb6cf" },
  expired: { label: "Hold expired", icon: Clock3, color: "#afb6cf" },
  sold: { label: "Ticket sale", icon: TicketIcon, color: "#79dfb2" },
  checked_in: { label: "Checked in", icon: CircleCheck, color: "#8ebfff" },
  cancelled: { label: "Ticket cancelled", icon: Undo2, color: "#ff9b8d" },
} as const;

function HistoryRow({ item }: { item: Activity }) {
  const { label, icon: Icon, color } = states[item.kind];
  const time = new Date(item.at);
  const stamp = time.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  return (
    <span className={s.historyRow}>
      <span style={{ color }}>
        <Icon size={15} />
        {label}
      </span>
      <span>#{item.order.slice(0, 8).toUpperCase()}</span>
      <span>{item.seats.join(", ")}</span>
      <strong style={{ color }}>
        {item.kind === "sold" && "+" + money(item.amount)}
        {item.kind === "cancelled" && "−" + money(Math.abs(item.amount))}
      </strong>
      <time dateTime={item.at}>{stamp}</time>
    </span>
  );
}

export function ActivityFeed({ event }: { event: EventRow }) {
  const [items, setItems] = useState<Activity[]>();
  const [error, setError] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [order, setOrder] = useState("");
  const { eventId, blocks } = event;
  useEffect(() => {
    let active = true;
    api<Activity[]>("activity", { eventId })
      .then((next) => {
        if (!active) return;
        setItems(next);
        setError(false);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [eventId, blocks]);
  const visible = order ? items?.filter((item) => item.order === order) : items;
  const orders = [...new Set(items?.map((item) => item.order))];
  return (
    <section aria-label="Transaction history" className={s.activity}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="activity-feed"
        aria-label={
          expanded ? "Hide transaction history" : "View transaction history"
        }
        onClick={() => setExpanded(!expanded)}
      >
        <span className={s.live}>Live activity</span>
        <span aria-live="polite">
          {error ? (
            <span className={s.historyMessage}>Reconnecting to activity…</span>
          ) : !items ? (
            <span className={s.historyMessage}>Loading activity…</span>
          ) : items[0] && !expanded ? (
            <HistoryRow item={items[0]} key={items[0].id} />
          ) : !items.length ? (
            <span className={s.historyMessage}>
              Waiting for the first reservation.
            </span>
          ) : (
            <span className={s.historyMessage}>
              Most recent {items.length}{" "}
              {items.length === 1 ? "transaction" : "transactions"} · Local time
            </span>
          )}
        </span>
        <b>
          {expanded ? "Hide history" : "View history"} <ChevronDown size={15} />
        </b>
      </button>
      <div hidden={!expanded} id="activity-feed" className={s.activityWrap}>
        {items?.length ? (
          <>
            <div className={s.historyControls}>
              <h3>Transaction history</h3>
              <label className={s.select}>
                <select
                  value={order}
                  aria-label="Filter by order"
                  onChange={(e) => setOrder(e.target.value)}
                >
                  <option value="">All orders</option>
                  {order && !orders.includes(order) && (
                    <option value={order}>
                      #{order.slice(0, 8).toUpperCase()}
                    </option>
                  )}
                  {orders.map((id) => (
                    <option key={id} value={id}>
                      #{id.slice(0, 8).toUpperCase()}
                    </option>
                  ))}
                </select>
                <ChevronDown size={14} />
              </label>
            </div>
            <div className={s.activityRows}>
              {visible?.length ? (
                visible.map((item) => <HistoryRow key={item.id} item={item} />)
              ) : (
                <p>No recent activity for this order.</p>
              )}
            </div>
          </>
        ) : (
          <p>Hold a seat or place an order to see its history.</p>
        )}
      </div>
    </section>
  );
}
