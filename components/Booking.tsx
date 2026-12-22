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
  Eye,
  ChevronDown,
  Clock3,
  CreditCard,
  LoaderCircle,
  LockKeyhole,
  Maximize,
  Minus,
  Plus,
  Sparkles,
  CalendarDays,
  MapPin,
  Ticket as TicketIcon,
  Wallet,
  X,
} from "lucide-react";
import { contiguous } from "@/lib/finder";
import SeatView from "./SeatView";
import { TourGuide } from "@/components/TourGuide";
import { tourEvent } from "@/lib/tour";
import { api, guestTab } from "@/lib/api";
import { useLive } from "@/lib/live";
import { formatDate } from "@/lib/shows";
import type { Show, Seat, Hold } from "@/lib/types";
import s from "./Booking.module.css";

type BookingProps = {
  guided?: boolean;
  returnToHost?: boolean;
  show: Show;
  onClose: () => void;
  onWallet: () => void;
};
type Snapshot = { seats: Seat[]; hold: Hold | null; serverNow?: number };
type Queue = { admitted: boolean; position: number };
const colors = ["#ff7854", "#b8a0ff", "#58d7bf", "#f3cc69", "#70afff"];
const dollars = (value: number) => "$" + value.toLocaleString("en-US");
const message = (error: unknown) =>
  error instanceof Error ? error.message : "Please try again.";
const seatName = (seat: Seat) =>
  `${seat.section} · Row ${seat.row} · Seat ${seat.number}`;
const dateLabel = (show: Show) =>
  formatDate(show, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

export default function Booking({
  show,
  guided: tourActive = false,
  onClose: close,
  onWallet: wallet,
  returnToHost,
}: BookingProps) {
  const guided = tourActive && !guestTab();
  const releaseOnUnmount = useRef(false);
  function exit(callback: () => void) {
    releaseOnUnmount.current = false;
    if (show.demand && (!review || count))
      void api("leave", { eventId: show.id }).catch(() => {});
    callback();
  }
  const onClose = () => exit(close);
  const onWallet = () => exit(wallet);

  const dialog = useRef<HTMLDialogElement>(null);
  const [queue, setQueue] = useState<Queue | null>(null);
  const [offline, setOffline] = useState(false);
  const [mapOffline, setMapOffline] = useState(false);
  const [review, setReview] = useState(false);
  const [count, setCount] = useState(0);

  // A tour jump can unmount the dialog without either exit button. Preserve
  // admission for a checkout that's still on hold, and free abandoned places.
  useLayoutEffect(() => {
    releaseOnUnmount.current =
      guided && show.demand && !!queue && (!review || count > 0);
  }, [guided, show.demand, queue, review, count]);
  useEffect(
    () => () => {
      if (releaseOnUnmount.current)
        void api("leave", { eventId: show.id }).catch(() => {});
    },
    [show.id],
  );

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
    timer = setTimeout(join, 0);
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
      data-guided={guided}
      ref={dialog}
      style={{ "--event-image": `url("${show.image}")` } as CSSProperties}
      aria-label={`Tickets for ${show.title}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className={s.header}>
        <div className={s.bar}>
          <button
            className={s.round}
            aria-label="Close booking"
            onClick={onClose}
          >
            {count ? <X size={19} /> : <ArrowLeft size={19} />}
          </button>
          <div className={s.event}>
            <strong>
              {show.title}{" "}
              {show.published && (
                <small className={s.role}>
                  {guestTab() ? "Guest buyer" : show.owned ? "Host" : "Guest"}
                </small>
              )}
            </strong>
            <p>
              {dateLabel(show)} · {show.venue}
            </p>
          </div>
          {!count && !waiting && (
            <ol className={s.steps} aria-label="Booking progress">
              {["Seats", "Checkout", "Tickets"].map((label, index) => (
                <li
                  key={label}
                  aria-current={index === Number(review) ? "step" : undefined}
                >
                  <span>
                    {index === 0 && review ? <Check size={14} /> : index + 1}
                  </span>
                  {label}
                </li>
              ))}
            </ol>
          )}
          {!count && (
            <span className={s.live} data-offline={offline || mapOffline}>
              <i />
              {offline || mapOffline
                ? "Reconnecting"
                : waiting
                  ? "High demand"
                  : "Live availability"}
            </span>
          )}
        </div>
      </header>
      {guided && (count > 0 || waiting) && (
        <TourGuide
          done={count > 0}
          onNext={count ? onWallet : undefined}
          hint={
            count
              ? "Open “View my tickets” to see the QR pass issued for each seat."
              : offline
                ? "Keep this window open while Encore reconnects to the waiting room."
                : "The waiting room admits buyers in order and opens the map automatically."
          }
        />
      )}
      {count > 0 ? (
        <section className={s.scene}>
          <div className={s.success} key="success">
            <span className={s.seal}>
              <Check size={34} />
            </span>
            <h1>You're in!</h1>
            <p>
              {count === 1 ? "Your ticket is" : `Your ${count} tickets are`}{" "}
              ready for {show.title}. Show your QR code at the door.
            </p>
            <button
              className={s.action}
              data-tour-target={guided}
              onClick={onWallet}
            >
              <Wallet size={18} /> View my tickets
            </button>
            <button className={s.link} onClick={onClose}>
              {returnToHost ? "Back to organizer" : "Back to events"}
            </button>
          </div>
        </section>
      ) : waiting ? (
        <section className={s.scene}>
          <div className={s.success} key="waiting">
            <div className={s.queue} aria-live="polite">
              <span>{queue ? queue.position : "…"}</span>
              <small>Place in line</small>
            </div>
            <h1>{queue ? "You’re in the queue" : "Checking admission…"}</h1>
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
        <SeatFlow
          show={show}
          guided={guided}
          onSuccess={setCount}
          onReview={setReview}
          onOffline={setMapOffline}
        />
      )}
    </dialog>
  );
}

function SeatFlow({
  show,
  guided,
  onSuccess,
  onReview,
  onOffline,
}: {
  show: Show;
  guided: boolean;
  onSuccess: (count: number) => void;
  onReview: (active: boolean) => void;
  onOffline: (active: boolean) => void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [stripe, setStripe] = useState(false);
  const hasSession = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState("");
  const [preview, setPreview] = useState(false);
  const [previewed, setPreviewed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [party, setParty] = useState(2);
  const [price, setPrice] = useState(0);
  const [suggested, setSuggested] = useState<Seat[]>();
  const skew = useRef(0);
  const [now, setNow] = useState(0);
  const request = useRef(0);
  const fetching = useRef(false);
  const locked = useRef(false);
  const idempotency = useRef({ selection: "", key: "" });
  const { seats = [], hold = null } = snapshot ?? {};
  useEffect(() => onReview(!!hold), [hold?.id, onReview]);
  useEffect(() => onOffline(!!offline), [offline, onOffline]);
  const remaining = hold
    ? Math.min(
        300,
        Math.max(0, Math.ceil((Date.parse(hold.expiresAt) - now) / 1000)),
      )
    : 0;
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
        setStripe(session.stripe && !show.published);
      }
      const data = await api<Snapshot>("seats", { eventId: show.id });
      if (version !== request.current) return;
      setOffline("");
      if (data.serverNow) skew.current = data.serverNow - Date.now();
      setNow(Date.now() + skew.current);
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
    const interval = setInterval(() => setNow(Date.now() + skew.current), 500);
    return () => clearInterval(interval);
  }, [hold?.id]);

  const lastHold = useRef<Hold | null>(null);
  useEffect(() => {
    const previous = lastHold.current;
    if (hold) idempotency.current.selection = "";
    if (
      !hold &&
      previous &&
      Date.parse(previous.expiresAt) <= Date.now() + skew.current
    ) {
      setError("Your hold expired. Choose available seats to continue.");
    }
    lastHold.current = hold;
  }, [hold]);

  useEffect(() => {
    if (hold && !remaining && !busy) refresh();
  }, [hold?.id, remaining, busy, refresh]);

  const chosen = seats.filter((seat) =>
    hold
      ? hold.seats.includes(seat.id)
      : selected.includes(seat.id) && seat.status === "available",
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
  const prices = [...new Set(seats.map((seat) => seat.price))].sort(
    (a, b) => b - a,
  );
  const color = (price: number) =>
    colors[prices.indexOf(price) % colors.length];
  const total =
    hold?.total ?? chosen.reduce((sum, seat) => sum + seat.price, 0);

  function toggle(seat: Seat) {
    if (busy || hold || seat.status !== "available") return;
    setError("");
    setSuggested(undefined);
    const ids = chosen.map((item) => item.id);
    if (ids.includes(seat.id)) setSelected(ids.filter((id) => id !== seat.id));
    else if (ids.length >= MAX_SEATS)
      setError(`You can select up to ${MAX_SEATS} seats.`);
    else setSelected([...ids, seat.id]);
  }

  const available = seats.filter((seat) => seat.status === "available");
  const matches = contiguous(available, party, price);
  const current = suggested
    ? matches.findIndex((group) =>
        group.every((seat, i) => seat.id === suggested[i]?.id),
      )
    : -1;
  const suggestedActive =
    current >= 0 &&
    chosen.length === party &&
    matches[current].every((seat) => selected.includes(seat.id));
  function changeCriteria(nextParty: number, nextPrice: number) {
    setParty(nextParty);
    setPrice(nextPrice);
    if (!suggestedActive) return;
    const best = contiguous(available, nextParty, nextPrice)[0];
    setSelected(best ? best.map((seat) => seat.id) : []);
    setSuggested(best);
    setExpanded(false);
  }
  function findSeats() {
    if (!matches.length || busy) return;
    const group = matches[suggestedActive ? (current + 1) % matches.length : 0];
    setError("");
    setSelected(group.map((seat) => seat.id));
    setSuggested(group);
    setExpanded(false);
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
        const next = await api<Hold>("reserve", {
          eventId: show.id,
          seatIds,
          key: idempotency.current.key,
        });
        idempotency.current.selection = "";
        setNow(Date.now() + skew.current);
        setSnapshot({ seats, hold: next });
        setSelected([]);
        setSuggested(undefined);
        setExpanded(false);
      } else if (hold && action === "release") {
        await api("release", { id: hold.id });
        setSelected(hold.seats);
        setSnapshot({
          seats: seats.map((seat) =>
            hold.seats.includes(seat.id)
              ? { ...seat, status: "available" }
              : seat,
          ),
          hold: null,
        });
        refreshAfter = true;
      } else if (hold) {
        const { url } = await api<{ url?: string }>("checkout", {
          id: hold.id,
        });
        if (url) {
          window.location.assign(url);
        } else {
          if (guided) tourEvent("booked");
          onSuccess(hold.seats.length);
          return;
        }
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
      <>
        {guided && (
          <TourGuide
            hint={
              offline
                ? "Select Retry to reconnect to live inventory."
                : "Encore is checking available seats and any existing hold."
            }
          />
        )}
        <section className={s.center}>
          {offline ? (
            <div className={s.success}>
              <p role="alert">{offline}</p>
              <button className={s.link} onClick={refresh}>
                Retry
              </button>
            </div>
          ) : (
            <LoaderCircle
              size={28}
              aria-label="Loading seat map"
              className={s.spin}
            />
          )}
        </section>
      </>
    );

  const alert = error || offline;
  const first = chosen[0];
  const selectionLabel =
    chosen.length > 1 &&
    chosen.every(
      (seat) => seat.section === first.section && seat.row === first.row,
    )
      ? first.section +
        " · Row " +
        first.row +
        " · Seats " +
        chosen.map((seat) => seat.number).join(", ")
      : first
        ? seatName(first) +
          (chosen.length > 1 ? " +" + (chosen.length - 1) : "")
        : "";
  const previewButton = chosen.length ? (
    <button
      className={s.preview}
      data-tour-target={guided && !previewed && !hold}
      onClick={() => {
        setPreview(true);
        setPreviewed(true);
        if (guided) tourEvent("previewed");
      }}
    >
      <Eye size={16} /> Seat view
    </button>
  ) : null;
  const hint = hold
    ? stripe
      ? "Choose “Continue to Stripe” and use a test card before the hold expires."
      : previewed
        ? "Choose “Confirm demo order” to issue QR tickets at no charge."
        : "Preview held seats with “Seat view” or choose “Confirm demo order”."
    : chosen.length
      ? previewed
        ? "Choose “Reserve seats” to hold your selection for five minutes."
        : "Open “Seat view” to see the stage in 3D from your selection."
      : !available.length
        ? "All seats are taken, so wait for a hold to expire or skip this stop."
        : !matches.length
          ? "Choose fewer tickets or another price to find adjacent seats."
          : party === 1
            ? "Select “Find seats” for a suggested seat, then open “Seat view”."
            : "Select “Find seats” to match adjacent seats at your chosen price.";
  return (
    <>
      {guided && <TourGuide hint={hint} />}
      <section
        ref={content}
        key={hold?.id ?? "map"}
        className={`${s.content} ${hold ? s.checkout : ""}`}
      >
        {hold ? (
          <article className={s.review}>
            <div className={s.timer} role="timer" data-urgent={remaining <= 60}>
              <Clock3 size={16} /> Seats held for {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")}
              <span style={{ width: Math.min(100, remaining / 3) + "%" }} />
            </div>
            <h1 tabIndex={-1}>Review &amp; pay</h1>
            <div className={s.when}>
              <div>
                <CalendarDays size={18} />
                {formatDate(show, {
                  weekday: "long",
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                })}{" "}
                ET
              </div>
              <div>
                <MapPin size={18} />
                {show.venue} · {show.city}
              </div>
            </div>
            <div className={s.payment}>
              <CreditCard size={21} />
              <div>
                <strong>{stripe ? "Stripe sandbox" : "Demo checkout"}</strong>
                <p>
                  {stripe
                    ? "Use a test card on Stripe. No real charges."
                    : "No payment needed. Confirm to create your tickets."}
                </p>
              </div>
            </div>
            <p className={s.hint}>
              <Wallet size={18} /> Your QR passes will be saved in My tickets on
              this browser.
            </p>
            <button
              className={s.link}
              disabled={busy}
              onClick={() => act("release")}
            >
              <ArrowLeft size={16} /> Release hold &amp; change seats
            </button>
          </article>
        ) : (
          <article className={s.map}>
            <div className={s.heading}>
              <h1 tabIndex={-1}>Choose your seats</h1>
              <small>
                {available.length
                  ? available.length + " available"
                  : "Sold out"}
              </small>
            </div>

            <div
              className={s.finder}
              role="group"
              aria-label="Find adjacent seats"
            >
              <div className={s.stepper}>
                <button
                  disabled={party === 1 || busy}
                  aria-label="Fewer tickets"
                  onClick={() => changeCriteria(party - 1, price)}
                >
                  <Minus size={16} />
                </button>
                <span aria-live="polite">
                  {party}
                  <span> {party === 1 ? "ticket" : "tickets"}</span>
                </span>
                <button
                  disabled={party === MAX_SEATS || busy}
                  aria-label="More tickets"
                  onClick={() => changeCriteria(party + 1, price)}
                >
                  <Plus size={16} />
                </button>
              </div>
              <label className={s.dropdown}>
                <select
                  aria-label="Price per seat"
                  disabled={busy}
                  value={price}
                  onChange={(e) =>
                    changeCriteria(party, Number(e.currentTarget.value))
                  }
                >
                  <option value="0">Any price</option>
                  {prices.map((p) => (
                    <option key={p} value={p}>
                      {dollars(p)} each
                    </option>
                  ))}
                </select>
                <ChevronDown size={15} />
              </label>
              <button
                className={s.find}
                data-tour-target={guided && !chosen.length && !!matches.length}
                disabled={
                  !matches.length ||
                  busy ||
                  (suggestedActive && matches.length === 1)
                }
                onClick={findSeats}
              >
                <Sparkles size={16} />
                {suggestedActive
                  ? matches.length > 1
                    ? "Next match"
                    : "Best match"
                  : "Find seats"}
              </button>
              <span className={s.finderHint}>
                {suggestedActive
                  ? current + 1 + " / " + matches.length + " matches"
                  : "or pick on the map"}
              </span>
            </div>
            {!matches.length && (
              <p className={s.warning} role="status">
                {!available.length
                  ? "Check back when a hold expires."
                  : party === 1
                    ? "Try another price."
                    : "No groups of " +
                      party +
                      " together. Try another price or fewer seats."}
              </p>
            )}
            <SeatMap
              seats={seats}
              chosen={chosen}
              color={color}
              suggested={suggested}
              onSelect={toggle}
            />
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
            style={{
              backgroundImage: `linear-gradient(transparent,rgba(0,0,0,.82)),url("${show.image}")`,
            }}
          >
            <strong>{show.title}</strong>
            <span>{show.subtitle}</span>
          </div>
          <div className={s.list}>
            <h2>
              {hold ? "Order summary" : "Your seats"}{" "}
              <span>{chosen.length}</span>
              {previewButton}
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
                <strong>Choose seats, then preview in 3D</strong>
                <p>
                  Use “Find seats” for adjacent seats or pick your own. Open
                  “Seat view” to look around from your row.
                </p>
              </div>
            )}
          </div>
          <div className={s.footer}>
            {alert && (
              <p className={s.error} role="alert">
                {alert}
              </p>
            )}
            {!hold && chosen.length > 0 && !expanded && (
              <p className={s.mobileSelection} aria-live="polite">
                {selectionLabel}
              </p>
            )}
            <div className={s.total} aria-live="polite">
              <span>
                Total <small>USD</small>
              </span>
              {!hold && (
                <button
                  onClick={() => setExpanded(!expanded)}
                  aria-expanded={expanded}
                >
                  {chosen.length} {chosen.length === 1 ? "seat" : "seats"}{" "}
                  <ChevronDown size={16} />
                </button>
              )}
              {!hold && !expanded && previewButton}
              <strong>{dollars(total)}</strong>
            </div>
            <button
              className={s.action}
              data-tour-target={guided && (!!hold || previewed)}
              disabled={busy || !chosen.length || (!!hold && remaining === 0)}
              onClick={() => act(hold ? "checkout" : "reserve")}
            >
              {busy ? (
                <LoaderCircle
                  className={s.spin}
                  size={18}
                  aria-label="Processing"
                />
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
                {!guided && !chosen.length ? (
                  <>
                    <Eye size={14} /> Choose seats for a 3D preview
                  </>
                ) : (
                  <>
                    <Clock3 size={14} /> Seats are held for 5 minutes at
                    checkout
                  </>
                )}
              </small>
            )}
          </div>
        </aside>
        {chosen.length > 0 && preview && (
          <SeatView
            guided={guided}
            seats={seats}
            chosen={chosen}
            show={show}
            close={() => setPreview(false)}
          />
        )}
      </section>
    </>
  );
}

const MAX_SEATS = 6;
const zooms = [1, 1.5, 2.25, 3.2, 4.5];
const arc = (x: number, y: number) =>
  y + 6 - 64 * ((x - 380) / 355) ** 2 * (0.38 + y / 780);
const angle = (x: number, y: number) =>
  (Math.atan(((-128 * (x - 380)) / 355 ** 2) * (0.38 + y / 780)) * 180) /
  Math.PI;

type SeatMapProps = {
  seats: Seat[];
  chosen: Seat[];
  color: (price: number) => string;
  onSelect: (seat: Seat) => void;
  suggested?: Seat[];
};

function SeatMap({ seats, chosen, color, onSelect, suggested }: SeatMapProps) {
  const viewport = useRef<HTMLDivElement>(null);
  // Frame the compact venue without changing the physical seat coordinates used by the camera.
  const studio =
    seats.length > 0 &&
    seats.every((s) => s.x >= 192 && s.x <= 568 && s.y <= 230);
  const box = studio
    ? { x: 158, y: -16, w: 444, h: 286 }
    : { x: 0, y: 0, w: 760, h: 490 };
  const [zoom, setZoom] = useState(0);
  const [hovered, setHovered] = useState<string>();
  const [active, setActive] = useState<string>();
  const focusSeat =
    seats.find((seat) => seat.id === active && seat.status === "available") ??
    seats.find((seat) => seat.status === "available");
  const tooltip = seats.find(
    (seat) => seat.id === hovered && seat.status === "available",
  );
  const sightline = tooltip ?? chosen.at(-1);
  const centers = new Map<
    string,
    { left: number; right: number; top: number; bottom: number; price: number }
  >();
  for (const { section, x, y, price } of seats) {
    const bounds = centers.get(section) ?? {
      left: x,
      right: x,
      top: y,
      bottom: y,
    };
    centers.set(section, {
      left: Math.min(x, bounds.left),
      right: Math.max(x, bounds.right),
      top: Math.min(y, bounds.top),
      bottom: Math.max(y, bounds.bottom),
      price,
    });
  }

  const [focus, setFocus] = useState({ x: 0.5, y: 0.5 });
  const drag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const pinch = useRef<number | null>(null);
  function zoomTo(level: number, x?: number, y?: number) {
    const el = viewport.current!;
    setFocus({
      x:
        x !== undefined
          ? (x - box.x) / box.w
          : (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
      y:
        y !== undefined
          ? (y - box.y) / box.h
          : (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
    });
    setZoom(Math.max(0, Math.min(zooms.length - 1, level)));
    setHovered(undefined);
  }

  function aim(x: number, y: number) {
    const level = viewport.current!.clientWidth < 520 ? 3 : 1;
    zoomTo(level, x, arc(x, y));
  }

  useLayoutEffect(() => {
    if (!suggested?.length || (!zoom && viewport.current!.clientWidth >= 520))
      return;
    const center = (suggested[0].x + suggested[suggested.length - 1].x) / 2;
    aim(center, suggested[0].y);
  }, [suggested]);

  useLayoutEffect(() => {
    const el = viewport.current!;
    el.scrollLeft = el.scrollWidth * focus.x - el.clientWidth / 2;
    el.scrollTop = el.scrollHeight * focus.y - el.clientHeight / 2;
  }, [zoom, focus]);

  useEffect(() => {
    const el = viewport.current!;
    function handlePinch(event: TouchEvent) {
      if (event.touches.length !== 2) {
        pinch.current = null;
        return;
      }
      if (event.cancelable) event.preventDefault();
      const [a, b] = Array.from(event.touches);
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (!pinch.current) {
        pinch.current = dist;
        return;
      }
      const ratio = dist / pinch.current;
      if (ratio > 1.24 || ratio < 0.8) {
        const rect = el.querySelector("svg")!.getBoundingClientRect();
        const x =
          (((a.clientX + b.clientX) / 2 - rect.left) * box.w) / rect.width +
          box.x;
        const y =
          (((a.clientY + b.clientY) / 2 - rect.top) * box.h) / rect.height +
          box.y;
        zoomTo(zoom + (ratio > 1 ? 1 : -1), x, y);
        pinch.current = dist;
      }
    }
    el.addEventListener("touchmove", handlePinch, { passive: false });
    el.addEventListener("touchend", handlePinch);
    return () => {
      el.removeEventListener("touchmove", handlePinch);
      el.removeEventListener("touchend", handlePinch);
    };
  }, [zoom]);

  function navigate(event: KeyboardEvent<SVGGElement>, seat: Seat) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(seat);
      return;
    }
    if (
      !["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key)
    )
      return;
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
      <div className={s.mapTools}>
        <label className={s.dropdown}>
          <select
            aria-label="Zoom to section"
            value=""
            onChange={(event) => {
              const section = centers.get(event.target.value);
              if (section)
                aim(
                  (section.left + section.right) / 2,
                  (section.top + section.bottom) / 2,
                );
            }}
          >
            <option value="" disabled>
              Zoom to section
            </option>
            {Array.from(centers.keys(), (name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
          <ChevronDown size={15} />
        </label>
        <span className={s.mapTip}>
          {tooltip
            ? seatName(tooltip)
            : zoom
              ? "Drag to pan"
              : "Tap a section name to zoom"}
        </span>
        <div className={s.controls}>
          <button
            aria-label="Zoom out"
            disabled={!zoom}
            onClick={() => zoomTo(zoom - 1)}
          >
            <Minus size={17} />
          </button>
          <button
            aria-label="Fit map"
            disabled={!zoom}
            onClick={() => zoomTo(0)}
          >
            <Maximize size={15} />
          </button>
          <button
            aria-label="Zoom in"
            disabled={zoom >= zooms.length - 1}
            onClick={() => zoomTo(zoom + 1)}
          >
            <Plus size={17} />
          </button>
        </div>
      </div>
      <div
        className={`${s.viewport} ${zoom ? s.zoom : ""}`}
        ref={viewport}
        onScroll={() => setHovered(undefined)}
        onPointerDown={(event) => {
          if (!zoom || event.pointerType !== "mouse" || event.button !== 0)
            return;
          const { scrollLeft: left, scrollTop: top } = event.currentTarget;
          drag.current = { x: event.clientX, y: event.clientY, left, top };
        }}
        onPointerMove={(event) => {
          if (!drag.current || event.buttons !== 1) return;
          const dx = drag.current.x - event.clientX,
            dy = drag.current.y - event.clientY;
          const view = event.currentTarget;
          if (
            !view.hasPointerCapture(event.pointerId) &&
            Math.hypot(dx, dy) > 4
          ) {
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
        <div
          style={{ "--zoom": zooms[zoom] } as CSSProperties}
          className={s.diagram}
        >
          <svg
            viewBox={[box.x, box.y, box.w, box.h].join(" ")}
            role="group"
            aria-label="Seat map. Navigate seats with the arrow keys and press Enter to select."
          >
            {sightline && (
              <g aria-hidden="true" pointerEvents="none">
                <path
                  d={`M262 43 L${sightline.x} ${arc(sightline.x, sightline.y)} L498 43 Q380 74 262 43`}
                  fill={color(sightline.price)}
                  fillOpacity=".105"
                  stroke={color(sightline.price)}
                  strokeWidth=".75"
                  strokeOpacity=".45"
                  strokeDasharray="4 4"
                />
              </g>
            )}
            <Stage />
            {Array.from(centers, ([name, bounds]) => {
              const { left, right, top, bottom, price } = bounds;
              const center = (left + right) / 2;
              const baseline = arc(center, top - 20);
              const start = left - 11,
                end = right + 11;
              const upper = top - 11,
                lower = bottom + 11;
              const control = (y: number) =>
                2 * arc(center, y) - (arc(start, y) + arc(end, y)) / 2;
              const path = `M${start} ${arc(start, upper)} Q${center} ${control(upper)} ${end} ${arc(end, upper)} L${end} ${arc(end, lower)} Q${center} ${control(lower)} ${start} ${arc(start, lower)} Z`;
              const maxLetters = Math.max(
                2,
                Math.floor((right - left + 22) / 9),
              );
              const label =
                name.length > maxLetters
                  ? name.slice(0, maxLetters - 1) + "…"
                  : name;
              return (
                <g key={name}>
                  <path
                    d={path}
                    fill={color(price)}
                    opacity=".055"
                    strokeWidth={2}
                    stroke={color(price)}
                  />
                  <g
                    transform={`translate(${center} ${baseline}) rotate(${angle(center, top)})`}
                    className={s.label}
                    aria-hidden="true"
                    onClick={() => aim(center, (top + bottom) / 2)}
                  >
                    <rect
                      x={-(right - left + 20) / 2}
                      width={right - left + 20}
                      y={-19}
                      height={26}
                      fill="transparent"
                    />
                    <text>{label}</text>
                  </g>
                </g>
              );
            })}
            {seats.map((seat) => {
              const available = seat.status === "available";
              const picked = chosen.some((item) => item.id === seat.id);
              return (
                <g
                  key={seat.id}
                  transform={`translate(${seat.x} ${arc(seat.x, seat.y)}) rotate(${angle(seat.x, seat.y)})`}
                  className={available ? s.seat : s.unavailable}
                  id={"seat-" + seat.id}
                  role="button"
                  aria-disabled={!available}
                  aria-pressed={picked}
                  aria-label={`${seatName(seat)} · ${available ? dollars(seat.price) : "Unavailable"}`}
                  tabIndex={seat.id === focusSeat?.id ? 0 : -1}
                  onKeyDown={(event) => navigate(event, seat)}
                  onClick={() => {
                    if (!available) return;
                    onSelect(seat);
                    if (!zoom && viewport.current!.clientWidth < 520)
                      aim(seat.x, seat.y);
                  }}
                  onMouseEnter={() => setHovered(seat.id)}
                  onMouseLeave={() => setHovered(undefined)}
                  onFocus={(event) => {
                    setActive(seat.id);
                    if (event.currentTarget.matches(":focus-visible"))
                      setHovered(seat.id);
                  }}
                  onBlur={() => setHovered(undefined)}
                >
                  <rect
                    x="-11.5"
                    y="-11.5"
                    width="23"
                    height="23"
                    fill="transparent"
                  />
                  <g
                    key={seat.status}
                    className={s.chair}
                    style={{ animationDelay: seat.y * 0.45 + "ms" }}
                  >
                    {picked && (
                      <circle
                        r="10.6"
                        fill="none"
                        stroke="#fff"
                        opacity=".7"
                        strokeWidth=".8"
                      />
                    )}
                    <rect
                      x="-8"
                      y="-7.6"
                      width="16"
                      height="15.8"
                      rx="5"
                      fill={
                        !available
                          ? "#33343a"
                          : picked
                            ? "#fff"
                            : color(seat.price)
                      }
                    />
                    {!picked && (
                      <path
                        d="M-5 4.9Q0 6.6 5 4.9"
                        fill="none"
                        stroke="#0c0c0e"
                        strokeWidth="1.1"
                        opacity=".45"
                        strokeLinecap="round"
                      />
                    )}
                    {!picked && available && (studio || zoom > 0) && (
                      <text
                        y="2.4"
                        fontSize="8"
                        fontWeight="800"
                        fill="#151515"
                      >
                        {seat.number}
                      </text>
                    )}
                  </g>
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
                left: `clamp(80px, ${((tooltip.x - box.x) / box.w) * 100}%, 100% - 80px)`,
                top: `${((arc(tooltip.x, tooltip.y) - box.y) / box.h) * 100}%`,
              }}
            >
              Row {tooltip.row} · Seat {tooltip.number} ·{" "}
              <b>{dollars(tooltip.price)}</b>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Stage() {
  const front = "M220 32Q380 87 540 32";
  return (
    <g aria-hidden="true">
      <defs>
        <linearGradient id="apron" x2="0%" y2="100%">
          <stop stopColor="#130f11" />
          <stop offset="1" stopColor="#87311d" />
        </linearGradient>
        <linearGradient id="haze" x2="0%" y2="100%">
          <stop stopColor="#ff8352" stopOpacity=".68" />
          <stop offset="1" stopColor="#ff5a32" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="rim">
          <stop stopColor="#ff5224" />
          <stop offset=".5" stopColor="#fff3df" />
          <stop offset="1" stopColor="#ff5224" />
        </linearGradient>
        <filter id="spill" x="-25%" y="-200%" width="150%" height="600%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
      </defs>
      <path
        d="M220 32Q380 87 540 32L670 123H90Z"
        fill="url(#haze)"
        opacity=".4"
      />
      {Array.from({ length: 9 }, (_, index) => {
        const x = 228 + 38 * index,
          y = 60 - 28 * ((x - 380) / 160) ** 2;
        return (
          <path
            key={x}
            className={s.lamp}
            d={`M${x - 2} ${y}h4l${(x - 380) * 0.85 + 24} 83h-52Z`}
            fill="url(#haze)"
            style={{ animationDelay: -index * 0.63 + "s" }}
          />
        );
      })}
      <path
        d="M220 32L236 7H524L540 32Q380 87 220 32"
        fill="url(#apron)"
        stroke="#ff986744"
      />
      <path
        d={front}
        stroke="#ff6426"
        strokeWidth={10}
        fill="none"
        filter="url(#spill)"
      />
      <path
        d={front}
        stroke="url(#rim)"
        strokeWidth={2.6}
        fill="none"
        strokeLinecap="round"
      />
      <path
        d={front}
        stroke="#ffe3ce"
        strokeWidth={2}
        strokeDasharray="0.5 7"
        transform="translate(0,-6)"
        fill="none"
        strokeLinecap="round"
      />
      <text x="380" y="34" className={s.stage}>
        STAGE
      </text>
    </g>
  );
}
