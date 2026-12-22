"use client";

import { useEffect, useRef, useState } from "react";
import { Overlay } from "./ShowDetails";
import { QRCodeCanvas } from "qrcode.react";
import {
  ArrowRight,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  MapPin,
  Maximize2,
  QrCode,
  RefreshCw,
  ScanLine,
  Ticket as TicketIcon,
  X,
} from "lucide-react";
import { shows, formatDate } from "@/lib/shows";
import { api, guestTab, session } from "@/lib/api";
import { useLive, rememberChannel } from "@/lib/live";
import { TourGuide } from "./TourGuide";
import { tourEvent } from "@/lib/tour";
import type { Show, Ticket } from "@/lib/types";
import s from "./Wallet.module.css";

const concert = (ticket: Ticket) =>
  ticket.show ?? shows.find((show) => show.id === ticket.eventId)!;
const date = (show: Show) =>
  formatDate(show, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
const time = (show: Show) =>
  formatDate(show, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
const locationOf = (show: Show) => show.venue + " · " + show.city;
const seatOf = ({ seat }: Ticket) =>
  seat.section + " · Row " + seat.row + " · Seat " + seat.number;
const quantity = (n: number) => n + " ticket" + (n === 1 ? "" : "s");
const canScan = (t: Ticket) => !t.show?.published || t.show.owned;

function download(href: string, name: string) {
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function calendar(show: Show) {
  const stamp = (d: Date) =>
    d
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(/\.\d+Z$/, "Z");
  const escape = (text: string) =>
    text.replace(/([,;\\])/g, "\\$1").replace(/\r?\n/g, "\\n");
  const content = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Encore//Event Wallet//EN",
    "BEGIN:VEVENT",
    "UID:" + show.id + "@events.encore.local",
    "DTSTAMP:" + stamp(new Date()),
    "DTSTART:" + stamp(new Date(show.date)),
    "SUMMARY:" + escape(show.title + " — " + show.subtitle),
    "LOCATION:" +
      escape(show.venue + ", " + show.city + (show.published ? "" : ", NY")),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");
  const url = URL.createObjectURL(
    new Blob([content], { type: "text/calendar;charset=utf-8" }),
  );
  download(url, show.id + ".ics");
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// The PNG contains the same bearer credential as the on-screen ticket.
// Render on-device, without sending the code to an image service.
function save(ticket: Ticket, qr: HTMLCanvasElement, full: boolean) {
  const { seat } = ticket,
    show = concert(ticket);
  const filename = [show.id, seat.section, seat.row + seat.number]
    .join("-")
    .replace(/[^a-zA-Z0-9_-]/g, "-");
  if (!full) {
    return { src: qr.toDataURL(), name: filename + "-qr.png" };
  }
  const card = document.createElement("canvas");
  card.width = 960;
  card.height = 1440;
  const ctx = card.getContext("2d");
  if (!ctx) throw Error("Canvas unavailable");
  const foil = ctx.createLinearGradient(0, 0, 960, 1440);
  ["#ff865a", "#ffc7e2", "#a6bbff", "#9bf8ef", "#e2a6ff", "#ffb99c"].forEach(
    (c, i) => foil.addColorStop(i / 5, c),
  );
  ctx.fillStyle = foil;
  ctx.fillRect(0, 0, 960, 1440);
  ctx.fillStyle = "#101014";
  ctx.fillRect(12, 12, 936, 1416);
  const print = (
    str: string,
    x: number,
    y: number,
    size: number,
    width = 810,
    tint = "#ffffff",
  ) => {
    ctx.fillStyle = tint;
    ctx.font = "bold " + size + "px system-ui, sans-serif";
    ctx.fillText(str, x, y, width);
  };
  print("ENCORE   /   ADMIT ONE", 75, 112, 26, 810, "#ff8259");
  print(show.title, 75, 244, 88);
  print(date(show) + "   ·   " + time(show), 75, 330, 36);
  print(locationOf(show), 75, 395, 31, 810, "#c5c5d0");
  print("SECTION", 75, 505, 22, 445, "#aeb3c2");
  print("ROW", 590, 505, 22, 100, "#aeb3c2");
  print("SEAT", 765, 505, 22, 110, "#aeb3c2");
  print(seat.section, 75, 576, 46, 455);
  print(seat.row, 590, 576, 46, 100);
  print(String(seat.number), 765, 576, 46, 110);
  ctx.fillStyle = foil;
  ctx.fillRect(75, 645, 810, 4);
  ctx.drawImage(qr, 180, 710, 600, 600);
  ctx.textAlign = "center";
  print("Show this code at the door", 480, 1380, 27);
  return { src: card.toDataURL(), name: filename + "-pass.png" };
}

function Stamp() {
  return (
    <span className={s.stamp} aria-hidden="true">
      <svg viewBox="0 0 48 48" fill="none">
        <circle
          cx="24"
          cy="24"
          r="21"
          stroke="currentColor"
          strokeWidth=".7"
          strokeDasharray="1.1 1.3"
        />
        <path
          d="M12 22v6m6-12v17m6-22v25m6-20v15m6-11v6"
          transform="skewX(-15) translate(6 0)"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

function Code({ ticket, large = false }: { ticket: Ticket; large?: boolean }) {
  return ticket.checkedIn ? (
    <div className={s.admitted}>
      <Check size={32} aria-hidden />
      Checked in
    </div>
  ) : (
    <QRCodeCanvas
      value={ticket.id}
      size={600}
      marginSize={4}
      level="M"
      className={large ? s.largeQR : s.code}
      title={"Ticket QR for " + seatOf(ticket)}
      role="img"
      aria-label={"Ticket QR for " + seatOf(ticket)}
    />
  );
}

function Seats({ ticket }: { ticket: Ticket }) {
  return (
    <div className={s.seats}>
      {Object.entries({
        Section: ticket.seat.section,
        Row: ticket.seat.row,
        Seat: ticket.seat.number,
      }).map(([label, value]) => (
        <div key={label}>
          <span>{label}</span>
          <strong>{value}</strong>
        </div>
      ))}
    </div>
  );
}

function Pager({
  number,
  total,
  step,
}: {
  number: number;
  total: number;
  step: (direction: number) => void;
}) {
  if (total === 1) return null;
  return (
    <div className={s.pager}>
      <button
        type="button"
        aria-label="Previous ticket"
        onClick={() => step(-1)}
      >
        <ChevronLeft size={18} />
      </button>
      <span aria-live="polite">
        {number} / {total}
      </span>
      <button type="button" aria-label="Next ticket" onClick={() => step(1)}>
        <ChevronRight size={18} />
      </button>
    </div>
  );
}

function Presentation({
  ticket,
  children,
  step,
  close,
}: {
  ticket: Ticket;
  children: React.ReactNode;
  step: (direction: number) => void;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const show = concert(ticket);
  useEffect(() => {
    const el = dialog.current!;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => {
      el.close();
      document.body.style.overflow = oldOverflow;
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className={s.scan}
      onCancel={close}
      aria-label="Show ticket at the door"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          step(e.key === "ArrowRight" ? 1 : -1);
        }
      }}
    >
      <section>
        <div className={s.scanHead}>
          <span>
            <QrCode size={18} />
            Entry pass
          </span>
          <button aria-label="Close entry pass" onClick={close}>
            <X size={21} />
          </button>
        </div>
        <div
          aria-live="polite"
          onTouchStart={(event) => {
            const touch = event.touches[0];
            start.current =
              event.touches.length === 1
                ? { x: touch.clientX, y: touch.clientY }
                : null;
          }}
          onTouchEnd={(event) => {
            if (!start.current) return;
            const touch = event.changedTouches[0];
            const dx = touch.clientX - start.current.x;
            const dy = touch.clientY - start.current.y;
            start.current = null;
            if (Math.abs(dx) > Math.max(52, 2 * Math.abs(dy)))
              step(dx < 0 ? 1 : -1);
          }}
        >
          <h2>{show.title}</h2>
          <p>
            {date(show)} · {time(show)}
          </p>
          <Seats ticket={ticket} />
          <Code ticket={ticket} large />
          <p>
            {ticket.checkedIn
              ? "This ticket has already been scanned."
              : "Show this code at the door."}
          </p>
        </div>
        {children}
      </section>
    </dialog>
  );
}

function Pass({ ticket, open }: { ticket: Ticket; open: () => void }) {
  const show = concert(ticket);
  const pass = useRef<HTMLElement>(null);
  const [feedback, setFeedback] = useState("");
  const [image, setImage] = useState<{ src: string; name: string }>();
  const [showId, setShowId] = useState(false);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 2400);
    return () => clearTimeout(timer);
  }, [feedback]);
  function saveAs(full: boolean) {
    try {
      const qr = pass.current?.querySelector("canvas");
      if (qr) {
        const item = save(ticket, qr, full);
        setImage(item);
        download(item.src, item.name);
      }
    } catch {
      setFeedback("Download unavailable. Open the entry pass.");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(ticket.id);
      setFeedback("Ticket ID copied");
    } catch {
      setShowId(true);
    }
  }
  return (
    <>
      <article
        ref={pass}
        className={s.ticket}
        onPointerMove={(e) => {
          if (e.pointerType !== "mouse") return;
          const b = e.currentTarget.getBoundingClientRect();
          e.currentTarget.style.setProperty(
            "--shine",
            ((e.clientX - b.left) / b.width) * 100 + "%",
          );
        }}
        onPointerLeave={(e) => e.currentTarget.style.removeProperty("--shine")}
      >
        <div className={s.paper}>
          <div
            className={s.art}
            style={{
              backgroundImage:
                "linear-gradient(0deg,#141419 0%,transparent 85%),linear-gradient(140deg,#0007,transparent 65%),url(" +
                show.image +
                ")",
            }}
          >
            <div className={s.brand}>
              <TicketIcon size={18} />
              Encore
            </div>
            <Stamp />
            <h2>{show.title}</h2>
          </div>
          <div className={s.info}>
            <time dateTime={show.date}>
              {date(show)} · {time(show)}
            </time>
            <p>
              <MapPin size={14} />
              {locationOf(show)}
            </p>
            <Seats ticket={ticket} />
          </div>
          <div className={s.stub}>
            <svg
              viewBox="0 0 480 180"
              preserveAspectRatio="none"
              aria-hidden="true"
              className={s.waves}
            >
              {Array.from({ length: 28 }, (_, i) => (
                <path
                  key={i}
                  d={`M-8,${36 + i * 6} C 110,${-130 + i * 12} 318,${288 - i * 11} 490,${i * 7}`}
                  stroke="currentColor"
                  strokeWidth=".8"
                  fill="none"
                />
              ))}
            </svg>
            {ticket.checkedIn ? (
              <Code ticket={ticket} />
            ) : (
              <>
                <button
                  type="button"
                  className={s.openCode}
                  onClick={open}
                  aria-label="Enlarge ticket QR code"
                >
                  <Code ticket={ticket} />
                </button>
                <div className={s.entry}>
                  <button type="button" onClick={open}>
                    <Maximize2 size={16} />
                    Show ticket
                  </button>
                  <button type="button" onClick={() => saveAs(false)}>
                    <Download size={16} />
                    Save QR
                  </button>
                  <button type="button" onClick={copy}>
                    <Copy size={16} />
                    Copy ID
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </article>
      {image && !ticket.checkedIn && (
        <Overlay
          title="Save ticket image"
          close={() => setImage(undefined)}
          className={s.exportSheet}
        >
          <div>
            <header>
              <h3>
                {image.name.endsWith("qr.png") ? "Save QR code" : "Save ticket"}
              </h3>
              <button
                aria-label="Close save options"
                onClick={() => setImage(undefined)}
              >
                <X size={20} />
              </button>
            </header>
            <img src={image.src} alt="Downloadable ticket image" />
            <p>
              If the download doesn’t start, save the image above or use this
              link.
            </p>
            <a href={image.src} download={image.name}>
              <Download size={16} /> Download PNG
            </a>
          </div>
        </Overlay>
      )}
      <div className={s.feedback} role="status">
        {feedback}
      </div>
      {showId && !ticket.checkedIn && (
        <input
          className={s.manual}
          aria-label="Ticket ID"
          readOnly
          value={ticket.id}
          onFocus={(e) => e.target.select()}
        />
      )}
      <div className={s.actions}>
        {!ticket.checkedIn && (
          <button type="button" onClick={() => saveAs(true)}>
            <Download size={17} />
            Save pass
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            calendar(show);
            setFeedback("Calendar file requested");
          }}
        >
          <CalendarPlus size={17} />
          Add to calendar
        </button>
      </div>
    </>
  );
}

function ordersOf(items: Ticket[], paid: string) {
  const orders = new Map<string, Ticket[]>();
  for (const ticket of items) {
    const key = ticket.holdId ?? ticket.id;
    if (!orders.has(key)) orders.set(key, []);
    orders.get(key)!.push(ticket);
  }
  return [...orders.values()]
    .map((tickets) =>
      tickets.sort((a, b) => a.seat.y - b.seat.y || a.seat.x - b.seat.x),
    )
    .sort(
      ([a], [b]) =>
        Number(b.holdId === paid) - Number(a.holdId === paid) ||
        b.purchasedAt.localeCompare(a.purchasedAt),
    );
}

function Collection({
  items,
  paid,
  onCancel,
  onWatch,
  onCurrent,
  onScan,
  guided,
}: {
  items: Ticket[];
  paid: string;
  onCancel: (t: Ticket) => void;
  onWatch: (id: string) => void;
  onCurrent: (id: string) => void;
  onScan?: (ticket: Ticket) => void;
  guided: boolean;
}) {
  const [id, setId] = useState("");
  const [present, setPresent] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const orders = ordersOf(items, paid);
  const all = orders.flat();
  const recommended = guided
    ? (all.find((t) => t.eventId === "pulse" && !t.checkedIn) ??
      all.find((t) => !t.checkedIn && canScan(t)) ??
      all.find(canScan))
    : undefined;
  const current = all.find((t) => t.id === id) ?? recommended ?? all[0];
  useEffect(() => {
    onCurrent(current.id);
    onWatch(current.show?.published ? current.eventId : "");
    return () => onWatch("");
  }, [current.eventId, current.id, onWatch, onCurrent]);
  const index = all.indexOf(current);
  const step = (n: number) =>
    setId(all[(index + n + all.length) % all.length].id);
  const pager = <Pager number={index + 1} total={all.length} step={step} />;
  function select(next: string) {
    setId(next);
    if (window.matchMedia("(max-width: 800px)").matches)
      stage.current?.scrollIntoView({ block: "start" });
  }
  return (
    <div className={s.collection}>
      <div className={s.orders}>
        <div className={s.heading}>
          <h1>My tickets</h1>
          <span>{all.length}</span>
        </div>
        <p>Saved to this browser. Download your passes for offline entry.</p>
        <div className={s.list}>
          {orders.map((group) => {
            const first = group[0],
              show = concert(first);
            return (
              <section key={first.id} className={s.group}>
                <div className={s.listing}>
                  <img alt="" src={show.image} />
                  <div>
                    <h2>{show.title}</h2>
                    <p>
                      {date(show)} · {time(show)}
                    </p>
                  </div>
                </div>
                {group.map((ticket) => (
                  <button
                    type="button"
                    key={ticket.id}
                    aria-pressed={ticket === current}
                    onClick={() => select(ticket.id)}
                  >
                    {ticket.checkedIn ? (
                      <Check size={17} />
                    ) : (
                      <TicketIcon size={17} />
                    )}
                    <span>{seatOf(ticket)}</span>
                    {ticket.checkedIn ? (
                      <small>Checked in</small>
                    ) : (
                      <ChevronRight size={16} />
                    )}
                  </button>
                ))}
                <div className={s.receipt}>
                  <span>{quantity(group.length)}</span>
                  <span>
                    $
                    {group
                      .reduce((sum, t) => sum + t.seat.price, 0)
                      .toLocaleString("en-US")}
                  </span>
                </div>
                {show.owned && (
                  <a
                    className={s.manageEvent}
                    href={"/?manage=" + show.id + "#organizer"}
                  >
                    Open guest list & check in <ArrowRight size={16} />
                  </a>
                )}
              </section>
            );
          })}
        </div>
      </div>
      <div className={s.stage} ref={stage}>
        <div className={s.passHead}>
          <h1>My tickets</h1>
          {pager}
        </div>
        {onScan && canScan(current) && (
          <button
            type="button"
            aria-label="Try check-in"
            className={s.tryScan}
            onClick={() => onScan(current)}
          >
            <ScanLine size={19} />
            <span>
              <strong>Try check-in</strong>
              <small>
                {current.checkedIn
                  ? "See why a second scan is rejected."
                  : "Use this pass at the gate. No camera needed."}
              </small>
            </span>
            <ArrowRight size={17} />
          </button>
        )}
        <Pass
          ticket={current}
          key={current.id}
          open={() => {
            // Keep the displayed QR stable even if another checkout settles.
            setId(current.id);
            setPresent(true);
            tourEvent("presented");
          }}
        />
        {current.show?.published && !current.checkedIn && (
          <button className={s.return} onClick={() => onCancel(current)}>
            Cancel this ticket
          </button>
        )}
      </div>
      {present && (
        <Presentation
          ticket={current}
          close={() => setPresent(false)}
          step={step}
        >
          {pager}
        </Presentation>
      )}
    </div>
  );
}

function Empty({ explore, guided }: { explore: () => void; guided: boolean }) {
  return (
    <div className={s.empty}>
      <div className={s.stack} aria-hidden="true">
        {[shows[1], shows[3], shows[0]].map((show) => (
          <div
            key={show.id}
            style={{ backgroundImage: "url(" + show.image + ")" }}
          >
            <TicketIcon size={24} />
          </div>
        ))}
      </div>
      <h1>My tickets</h1>
      <p>After checkout, your entry passes will appear here in this browser.</p>
      <button className="primary" onClick={explore}>
        {guided ? "Book a demo ticket" : "Discover events"}
        <ArrowRight size={18} />
      </button>
    </div>
  );
}

export default function Wallet({
  explore,
  paid,
  onScan,
  guided = false,
}: {
  explore: () => void;
  paid: string;
  onScan?: (ticket: Ticket) => void;
  guided?: boolean;
}) {
  const [items, setItems] = useState<Ticket[]>();
  const [activeId, onCurrent] = useState("");
  const selected = items?.find((t) => t.id === activeId);
  const eligible = !!selected && canScan(selected);
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    if (guestTab()) return;
    void session()
      .then((state) => setDemo(state.demo))
      .catch(() => {});
  }, []);
  // Subscribe to the currently presented pass. The regular wallet refresh
  // still reconciles changes to tickets from any other event.
  const [watchId, setWatchId] = useState("");
  const [returning, setReturning] = useState<Ticket>();
  const [working, setWorking] = useState(false);
  const [failure, setFailure] = useState("");
  const [returned, setReturned] = useState<Ticket>();
  async function cancel() {
    if (!returning || working) return;
    setWorking(true);
    try {
      await api("cancelTicket", {
        eventId: returning.eventId,
        ticketId: returning.id,
      });
      setItems((list) => list?.filter((t) => t.id !== returning.id));
      setReturned(returning);
      setReturning(undefined);
      setRetry((n) => n + 1);
    } catch (e) {
      setFailure(e instanceof Error ? e.message : "Couldn't return this seat.");
    } finally {
      setWorking(false);
    }
  }
  const [offline, setOffline] = useState(false);
  const [retry, setRetry] = useState(0);
  useLive(watchId, () => setRetry((n) => n + 1), false);
  const [delayed, setDelayed] = useState(false);
  const [dismissed, setDismissed] = useState("");
  const pending =
    !!paid && dismissed !== paid && !items?.some((t) => t.holdId === paid);
  useEffect(() => {
    setDelayed(false);
    if (!pending) return;
    const timer = setTimeout(() => setDelayed(true), 20000);
    return () => clearTimeout(timer);
  }, [pending, paid, retry]);
  useEffect(() => {
    let live = true,
      busy = false;
    async function sync() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const next = await api<Ticket[]>("tickets");
        if (live) {
          for (const item of next) if (item.show) rememberChannel(item.show);
          setItems(next);
          setOffline(false);
        }
      } catch {
        if (live) setOffline(true);
      } finally {
        busy = false;
      }
    }
    sync();
    const timer = setInterval(sync, pending && !delayed ? 1800 : 6500);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [pending, delayed, retry]);
  const waiting = offline || pending || !items;
  return (
    <>
      {guided && (
        <TourGuide
          hint={
            !items
              ? "Loading your passes…"
              : !items.length
                ? "No ticket yet? Choose Book a demo ticket to start at the seat map."
                : !eligible
                  ? "Only the host can scan this invitation. Select a sample pass or book one in the previous step."
                  : selected.checkedIn
                    ? "This pass is already used. Select Try check-in to test duplicate protection."
                    : "Open “Show ticket” to see the QR code. Then choose “Try check-in” to admit this pass."
          }
          done={eligible}
          onNext={onScan && eligible ? () => onScan(selected) : undefined}
        />
      )}
      <main className={"wrap " + s.wallet} data-tour={guided}>
        {returning && (
          <Overlay
            className={s.exportSheet}
            title="Cancel this ticket?"
            close={() => {
              if (!working) setReturning(undefined);
            }}
          >
            <div className={s.confirm}>
              <h2>Cancel this ticket?</h2>
              <p>
                <strong>{returning.show?.title}</strong>
                <br />
                {seatOf(returning)}
              </p>
              <p>
                The QR code will stop working and someone else can book this
                seat. This was a demo order, so no money will move.
              </p>
              {failure && <p role="alert">{failure}</p>}
              <button disabled={working} className="primary" onClick={cancel}>
                {working ? "Cancelling…" : "Confirm cancellation"}
              </button>
              <button
                disabled={working}
                onClick={() => setReturning(undefined)}
              >
                Keep ticket
              </button>
            </div>
          </Overlay>
        )}
        {returned && (
          <div className={s.notice} role="status">
            <span>
              {seatOf(returned)} cancelled. The seat has been released.
            </span>
            <a href={"/?show=" + returned.eventId}>View seats</a>
            <button onClick={() => setReturned(undefined)} aria-label="Dismiss">
              <X size={16} />
            </button>
          </div>
        )}
        {waiting && (
          <div className={s.notice} role="status">
            <span>
              {offline
                ? "Cannot refresh passes. Retrying automatically."
                : pending
                  ? delayed
                    ? "No tickets received for this payment yet. Check your payment status before ordering again."
                    : "Waiting for payment confirmation…"
                  : "Loading your tickets…"}
            </span>
            {(offline || delayed) && (
              <button type="button" onClick={() => setRetry((n) => n + 1)}>
                <RefreshCw size={15} />
                Retry
              </button>
            )}
            {pending && delayed && (
              <button type="button" onClick={() => setDismissed(paid)}>
                Dismiss
              </button>
            )}
          </div>
        )}
        {items && items.length > 0 ? (
          <Collection
            items={items}
            guided={guided}
            onScan={demo ? onScan : undefined}
            onWatch={setWatchId}
            onCurrent={onCurrent}
            paid={paid}
            onCancel={(t) => {
              setFailure("");
              setReturning(t);
            }}
          />
        ) : (
          !waiting && <Empty explore={explore} guided={guided} />
        )}
      </main>
    </>
  );
}
