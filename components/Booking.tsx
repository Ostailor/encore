"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type CSSProperties,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Clock3,
  CreditCard,
  LoaderCircle,
  LockKeyhole,
  Maximize,
  Minus,
  Plus,
  Ticket as TicketIcon,
  Wallet,
  X,
} from "lucide-react";
import { api } from "@/lib/api";
import { useLive } from "@/lib/live";
import { formatDate } from "@/lib/shows";
import type { Show, Seat, Hold } from "@/lib/types";
import s from "./Booking.module.css";

type BookingProps = { show: Show; onClose: () => void; onWallet: () => void };
type Snapshot = { seats: Seat[]; hold: Hold | null };
type Queue = { admitted: boolean; position: number };
const colors = ["#ff7854", "#b8a0ff", "#58d7bf", "#f3cc69", "#70afff"];
const dollars = (value: number) => "$" + value.toLocaleString("en-US");
const message = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
const seatName = (seat: Seat) => `${seat.section} · Row ${seat.row} · Seat ${seat.number}`;
const dateLabel = (show: Show) =>
  formatDate(show, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function Booking({ show, onClose, onWallet }: BookingProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [offline, setOffline] = useState(false);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const element = dialog.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    element.showModal();
    return () => {
      element.close();
      document.body.style.overflow = overflow;
    };
  }, []);

  useEffect(() => {
    if (!show.demand || count) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function join() {
      let delay = 2000;
      try {
        const next = await api<Queue>("queue", { eventId: show.id });
        if (cancelled) return;
        setOffline(false);
        setQueue(next);
        if (next.admitted) delay = 60_000;
      } catch {
        if (!cancelled) setOffline(true);
      }
      if (!cancelled) timer = setTimeout(join, delay);
    }
    join();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [show.demand, show.id, count]);

  const waiting = show.demand && !queue?.admitted;
  useLayoutEffect(() => {
    if (count) {
      dialog.current?.scrollTo(0, 0);
      dialog.current?.querySelector<HTMLButtonElement>(`.${s.action}`)?.focus();
    }
  }, [count]);
  return (
    <dialog
      className={s.dialog}
      ref={dialog}
      aria-label={`Tickets for ${show.title}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className={s.header}>
        <div className={s.bar}>
          <button className={s.round} aria-label="Close booking" onClick={onClose}>
            {count ? <X size={19} /> : <ArrowLeft size={19} />}
          </button>
          <div className={s.event}>
            <strong>{show.title}</strong>
            <p>
              {dateLabel(show)} · {show.venue}, {show.city}
            </p>
          </div>
          {!count && (
            <span className={s.live}>
              <i />
              {offline ? "Reconnecting" : waiting ? "High demand" : "Live availability"}
            </span>
          )}
        </div>
      </header>

      {count > 0 ? (
        <section className={s.center}>
          <div className={s.success} key="success">
            <span className={s.seal}>
              <Check size={34} />
            </span>
            <h1>You're in!</h1>
            <p>
              {count === 1 ? "Your ticket is" : `Your ${count} tickets are`} ready for {show.title}. Show your
              QR code at the door.
            </p>
            <button className={s.action} onClick={onWallet}>
              <Wallet size={18} /> View my tickets
            </button>
            <button className={s.link} onClick={onClose}>
              Back to events
            </button>
          </div>
        </section>
      ) : waiting ? (
        <section className={s.center}>
          <div className={s.success} key="waiting">
            <div className={s.queue} aria-live="polite">
              <span>{queue ? queue.position : "…"}</span>
              <small>In line</small>
            </div>
            <h1>You're in the queue</h1>
            <p>
              {offline
                ? "Connection interrupted. Trying to reconnect…"
                : "Keep this page open. Your seat map will appear automatically when it’s your turn."}
            </p>
            <button className={s.link} onClick={onClose}>
              Leave waiting room
            </button>
          </div>
        </section>
      ) : (
        <SeatFlow show={show} onSuccess={setCount} />
      )}
    </dialog>
  );
}

function SeatFlow({ show, onSuccess }: { show: Show; onSuccess: (count: number) => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [stripe, setStripe] = useState(false);
  const hasSession = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(0);
  const request = useRef(0);
  const fetching = useRef(false);
  const locked = useRef(false);
  const idempotency = useRef({ selection: "", key: "" });
  const { seats = [], hold = null } = snapshot ?? {};
  const remaining = hold ? Math.max(0, Math.ceil((Date.parse(hold.expiresAt) - now) / 1000)) : 0;
  const content = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    content.current?.closest("dialog")?.scrollTo(0, 0);
    content.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [hold?.id, !!snapshot]);

  const refresh = useCallback(async () => {
    if (locked.current || fetching.current) return;
    fetching.current = true;
    const version = ++request.current;
    try {
      if (!hasSession.current) {
        const session = await api<{ stripe: boolean }>("session");
        if (version !== request.current) return;
        hasSession.current = true;
        setStripe(session.stripe);
      }
      const data = await api<Snapshot>("seats", { eventId: show.id });
      if (version !== request.current) return;
      setOffline("");
      setNow(Date.now());
      setSnapshot(data);
    } catch (err) {
      if (version === request.current) setOffline(message(err));
    } finally {
      if (version === request.current) fetching.current = false;
    }
  }, [show.id]);
  useLive(show.id, refresh);
  useEffect(() => {
    refresh();
    return () => {
      request.current++;
      fetching.current = false;
    };
  }, [refresh]);

  useEffect(() => {
    if (!hold) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [hold?.id]);

  const lastHold = useRef<Hold | null>(null);
  useEffect(() => {
    const previous = lastHold.current;
    if (hold) idempotency.current.selection = "";
    if (!hold && previous && Date.parse(previous.expiresAt) <= Date.now()) {
      setError("Your hold expired. Choose available seats to continue.");
    }
    lastHold.current = hold;
  }, [hold]);

  useEffect(() => {
    if (hold && !remaining && !busy) refresh();
  }, [hold?.id, remaining, busy, refresh]);

  const chosen = seats.filter((seat) =>
    hold ? hold.seats.includes(seat.id) : selected.includes(seat.id) && seat.status === "available",
  );
  useEffect(() => {
    if (!hold && selected.length && !busy) {
      const available = selected.filter((id) =>
        seats.some((seat) => seat.id === id && seat.status === "available"),
      );
      if (available.length !== selected.length) {
        setSelected(available);
        setError("Some seats are no longer available. Review your selection.");
      }
    }
  }, [seats, hold, selected, busy]);
  const prices = [...new Set(seats.map((seat) => seat.price))].sort((a, b) => b - a);
  const color = (price: number) => colors[prices.indexOf(price) % colors.length];
  const total = hold?.total ?? chosen.reduce((sum, seat) => sum + seat.price, 0);

  function toggle(seat: Seat) {
    if (busy || hold || seat.status !== "available") return;
    setError("");
    const ids = chosen.map((item) => item.id);
    if (ids.includes(seat.id)) setSelected(ids.filter((id) => id !== seat.id));
    else if (ids.length >= MAX_SEATS) setError(`You can select up to ${MAX_SEATS} seats.`);
    else setSelected([...ids, seat.id]);
  }

  async function act(action: "reserve" | "release" | "checkout") {
    if (locked.current) return;
    locked.current = true;
    fetching.current = false;
    request.current++;
    setBusy(true);
    setError("");
    let refreshAfter = false;
    try {
      if (action === "reserve") {
        const seatIds = chosen.map((seat) => seat.id);
        const selection = JSON.stringify(seatIds);
        if (selection !== idempotency.current.selection) {
          idempotency.current = { selection, key: crypto.randomUUID() };
        }
        const next = await api<Hold>("reserve", { eventId: show.id, seatIds, key: idempotency.current.key });
        idempotency.current.selection = "";
        setNow(Date.now());
        setSnapshot({ seats, hold: next });
        setSelected([]);
        setExpanded(false);
      } else if (hold && action === "release") {
        await api("release", { id: hold.id });
        setSelected(hold.seats);
        setSnapshot({
          seats: seats.map((seat) =>
            hold.seats.includes(seat.id) ? { ...seat, status: "available" } : seat,
          ),
          hold: null,
        });
        refreshAfter = true;
      } else if (hold) {
        const { url } = await api<{ url?: string }>("checkout", { id: hold.id });
        if (url) window.location.assign(url);
        else onSuccess(hold.seats.length);
        return;
      }
    } catch (err) {
      setError(message(err));
      refreshAfter = true;
    }
    locked.current = false;
    setBusy(false);
    if (refreshAfter) refresh();
  }

  if (!snapshot)
    return (
      <section className={s.center}>
        {offline ? (
          <div className={s.success}>
            <p role="alert">{offline}</p>
            <button className={s.link} onClick={refresh}>
              Retry
            </button>
          </div>
        ) : (
          <LoaderCircle size={28} aria-label="Loading seat map" className={s.spin} />
        )}
      </section>
    );

  const alert = error || offline;
  return (
    <section ref={content} key={hold?.id ?? "map"} className={`${s.content} ${hold ? s.checkout : ""}`}>
      {hold ? (
        <article className={s.review}>
          <span className={s.timer} role="timer">
            <Clock3 size={17} /> Seats held for {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </span>
          <h1 tabIndex={-1}>Checkout</h1>
          <div className={s.payment}>
            <CreditCard size={24} />
            <div>
              <strong>{stripe ? "Stripe sandbox" : "Demo checkout"}</strong>
              <p>
                {stripe
                  ? "Continue to Stripe to pay with a test card. No real charges."
                  : "Try the full ticket experience without a card. No money will be charged."}
              </p>
            </div>
          </div>
          <p className={s.hint}>
            <TicketIcon size={19} /> Your QR tickets will appear in My tickets after checkout.
          </p>
          <button className={s.link} disabled={busy} onClick={() => act("release")}>
            <ArrowLeft size={16} /> Release hold &amp; edit seats
          </button>
        </article>
      ) : (
        <article className={s.map}>
          <div className={s.heading}>
            <h1 tabIndex={-1}>Choose your seats</h1>
            <small>{seats.filter((seat) => seat.status === "available").length} available</small>
          </div>
          <SeatMap seats={seats} chosen={chosen} color={color} onSelect={toggle} />
          <div className={s.legend}>
            {prices.map((price) => (
              <span key={price}>
                <i style={{ background: color(price) }} />
                {dollars(price)}
              </span>
            ))}
            <span>
              <i className={s.picked}>
                <Check size={9} strokeWidth={4} />
              </i>
              Selected
            </span>
            <span>
              <i />
              Unavailable
            </span>
          </div>
        </article>
      )}
      <aside className={`${s.cart} ${expanded ? s.expanded : ""}`}>
        <div
          className={s.photo}
          style={{ backgroundImage: `linear-gradient(transparent,rgba(0,0,0,.82)),url("${show.image}")` }}
        >
          <strong>{show.title}</strong>
          <span>{dateLabel(show)}</span>
        </div>
        <div className={s.list}>
          <h2>
            {hold ? "Order summary" : "Your seats"} <span>{chosen.length}</span>
          </h2>
          {chosen.length ? (
            chosen.map((seat) => (
              <div className={s.line} key={seat.id}>
                <i style={{ background: color(seat.price) }} />
                <div>
                  <strong>{seat.section}</strong>
                  <small>
                    Row {seat.row} · Seat {seat.number}
                  </small>
                </div>
                <b>{dollars(seat.price)}</b>
                {!hold && (
                  <button
                    disabled={busy}
                    aria-label={`Remove ${seatName(seat)}`}
                    onClick={() => toggle(seat)}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            ))
          ) : (
            <div className={s.empty}>
              <TicketIcon size={32} strokeWidth={1.5} />
              <strong>No seats selected</strong>
              <p>Select up to {MAX_SEATS} seats on the map.</p>
            </div>
          )}
        </div>
        <div className={s.footer}>
          {alert && (
            <p className={s.error} role="alert">
              {alert}
            </p>
          )}
          <div className={s.total} aria-live="polite">
            <span>
              Total <small>USD</small>
            </span>
            {!hold && (
              <button onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
                {chosen.length} {chosen.length === 1 ? "seat" : "seats"} <ChevronDown size={16} />
              </button>
            )}
            <strong>{dollars(total)}</strong>
          </div>
          <button
            className={s.action}
            disabled={busy || !chosen.length || (!!hold && remaining === 0)}
            onClick={() => act(hold ? "checkout" : "reserve")}
          >
            {busy ? (
              <LoaderCircle className={s.spin} size={18} aria-label="Processing" />
            ) : hold ? (
              <>
                <LockKeyhole size={17} />
                {stripe ? "Continue to Stripe" : "Confirm demo order"}
              </>
            ) : (
              <>
                Reserve seats <ArrowRight size={18} />
              </>
            )}
          </button>
          {!hold && (
            <small className={s.note}>
              <Clock3 size={14} /> Seats are held for 5 minutes at checkout
            </small>
          )}
        </div>
      </aside>
    </section>
  );
}

const MAX_SEATS = 6;
const zooms = [1, 1.45, 2, 2.6, 3.5];

type SeatMapProps = {
  seats: Seat[];
  chosen: Seat[];
  color: (price: number) => string;
  onSelect: (seat: Seat) => void;
};

function SeatMap({ seats, chosen, color, onSelect }: SeatMapProps) {
  const viewport = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  const [hovered, setHovered] = useState<string>();
  const [active, setActive] = useState<string>();
  const focusSeat =
    seats.find((seat) => seat.id === active && seat.status === "available") ??
    seats.find((seat) => seat.status === "available");
  const tooltip = seats.find((seat) => seat.id === hovered && seat.status === "available");
  const centers = new Map<string, { left: number; right: number; top: number }>();
  for (const { section, x, y } of seats) {
    const bounds = centers.get(section) ?? { left: x, right: x, top: y };
    centers.set(section, {
      left: Math.min(x, bounds.left),
      right: Math.max(x, bounds.right),
      top: Math.min(y, bounds.top),
    });
  }

  const focalPoint = useRef({ x: 0.5, y: 0.5 });
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  function zoomTo(level: number) {
    const el = viewport.current!;
    focalPoint.current = {
      x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    };
    setZoom(level);
  }
  useLayoutEffect(() => {
    const el = viewport.current!;
    el.scrollLeft = el.scrollWidth * focalPoint.current.x - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight * focalPoint.current.y - el.clientHeight / 2;
  }, [zoom]);

  function navigate(event: KeyboardEvent<SVGGElement>, seat: Seat) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(seat);
      return;
    }
    if (!["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key)) return;
    event.preventDefault();
    const vertical = ["ArrowDown", "ArrowUp"].includes(event.key);
    const direction = ["ArrowDown", "ArrowRight"].includes(event.key) ? 1 : -1;
    let best = Infinity;
    let nearest: Seat | undefined;
    for (const other of seats) {
      if (other.status !== "available") continue;
      const dx = other.x - seat.x;
      const dy = other.y - seat.y;
      const forward = direction * (vertical ? dy : dx);
      const cost = forward + Math.abs(vertical ? dx : dy) * 5;
      if (forward > 0 && cost < best) {
        best = cost;
        nearest = other;
      }
    }
    if (nearest) {
      const target = document.getElementById("seat-" + nearest.id);
      target?.focus();
      target?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  return (
    <div className={s.canvas}>
      <div className={s.controls}>
        <button aria-label="Zoom out" disabled={!zoom} onClick={() => zoomTo(zoom - 1)}>
          <Minus size={17} />
        </button>
        <button aria-label="Fit map" disabled={!zoom} onClick={() => zoomTo(0)}>
          <Maximize size={15} />
        </button>
        <button aria-label="Zoom in" disabled={zoom >= zooms.length - 1} onClick={() => zoomTo(zoom + 1)}>
          <Plus size={17} />
        </button>
      </div>
      <div
        className={`${s.viewport} ${zoom ? s.zoom : ""}`}
        ref={viewport}
        onPointerDown={(event) => {
          if (!zoom || event.pointerType !== "mouse" || event.button !== 0) return;
          const { scrollLeft: left, scrollTop: top } = event.currentTarget;
          drag.current = { x: event.clientX, y: event.clientY, left, top };
        }}
        onPointerMove={(event) => {
          if (!drag.current || event.buttons !== 1) return;
          const dx = drag.current.x - event.clientX,
            dy = drag.current.y - event.clientY;
          const view = event.currentTarget;
          if (!view.hasPointerCapture(event.pointerId) && Math.hypot(dx, dy) > 4) {
            view.setPointerCapture(event.pointerId);
            setHovered(undefined);
          }
          if (view.hasPointerCapture(event.pointerId)) {
            view.scrollLeft = drag.current.left + dx;
            view.scrollTop = drag.current.top + dy;
          }
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <div style={{ "--zoom": zooms[zoom] } as CSSProperties} className={s.diagram}>
          <svg
            viewBox="0 0 760 490"
            role="group"
            aria-label="Seat map. Navigate seats with the arrow keys and press Enter to select."
          >
            <defs>
              <linearGradient id="stage-light" x2="0" y2="1">
                <stop stopColor="#fff" stopOpacity=".2" />
                <stop offset="1" stopColor="#fff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d="M210 21Q380 -1 550 21L582 74H178Z" fill="url(#stage-light)" />
            <path
              d="M210 21Q380 -1 550 21"
              stroke="#fafafa"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
            <text x="380" y="43" className={s.stage}>
              STAGE
            </text>
            {Array.from(centers, ([section, bounds]) => (
              <text
                key={section}
                x={(bounds.left + bounds.right) / 2}
                y={bounds.top - 18}
                className={s.label}
              >
                {section}
              </text>
            ))}
            {seats.map((seat) => {
              const available = seat.status === "available";
              const picked = chosen.some((item) => item.id === seat.id);
              return (
                <g
                  key={seat.id}
                  transform={`translate(${seat.x} ${seat.y})`}
                  className={available ? s.seat : s.unavailable}
                  id={"seat-" + seat.id}
                  role="button"
                  aria-disabled={!available}
                  aria-pressed={picked}
                  aria-label={`${seatName(seat)} · ${available ? dollars(seat.price) : "Unavailable"}`}
                  tabIndex={seat.id === focusSeat?.id ? 0 : -1}
                  onKeyDown={(event) => navigate(event, seat)}
                  onClick={() => onSelect(seat)}
                  onMouseEnter={() => setHovered(seat.id)}
                  onMouseLeave={() => setHovered(undefined)}
                  onFocus={(event) => {
                    setActive(seat.id);
                    if (event.currentTarget.matches(":focus-visible")) setHovered(seat.id);
                  }}
                  onBlur={() => setHovered(undefined)}
                >
                  <rect x="-11.5" y="-11.5" width="23" height="23" fill="transparent" />
                  <circle
                    r={picked ? 9.5 : 7.6}
                    fill={!available ? "#303034" : picked ? "#fff" : color(seat.price)}
                    style={{ animationDelay: `${seat.y / 2}ms` }}
                  />
                  {picked && (
                    <path
                      d="M-4 0L-1 3 4-3"
                      fill="none"
                      stroke="#111"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  )}
                </g>
              );
            })}
          </svg>
          {tooltip && (
            <div
              className={s.tooltip}
              style={{
                left: `clamp(80px, ${(tooltip.x / 760) * 100}%, 100% - 80px)`,
                top: `${(tooltip.y / 490) * 100}%`,
              }}
            >
              Row {tooltip.row} · Seat {tooltip.number} · <b>{dollars(tooltip.price)}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
