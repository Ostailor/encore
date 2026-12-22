"use client";
import { useEffect, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import {
  ArrowRight,
  Check,
  Copy,
  Ticket as TicketIcon,
  Download,
} from "lucide-react";
import { shows, formatDate } from "@/lib/shows";
import { api } from "@/lib/api";
import type { Ticket } from "@/lib/types";
import s from "./Wallet.module.css";

function Pass({ ticket }: { ticket: Ticket }) {
  const show = shows.find((e) => e.id === ticket.eventId)!;
  const [copied, setCopied] = useState(false);
  const { seat } = ticket;
  function download() {
    const qr = document.getElementById(ticket.id) as HTMLCanvasElement;
    const link = document.createElement("a");
    link.href = qr.toDataURL("image/png");
    link.download = show.id + "-" + seat.row + seat.number + ".png";
    link.click();
  }
  return (
    <article className={s.ticket}>
      <div className={s.content}>
        <div
          className={s.art}
          style={{
            backgroundImage:
              "linear-gradient(0deg,#131317,transparent 90%),url(" +
              show.image +
              ")",
          }}
        >
          <span>
            <TicketIcon size={15} />
            Encore
          </span>
          <h2>{show.title}</h2>
        </div>
        <div className={s.info}>
          <strong>
            {formatDate(show, {
              weekday: "short",
              month: "short",
              day: "numeric",
              year: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}
          </strong>
          <p>
            {show.venue} · {show.city}
          </p>
          <div className={s.row}>
            {[
              ["Section", seat.section],
              ["Row", seat.row],
              ["Seat", seat.number],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </div>
        <div className={s.stub}>
          {ticket.checkedIn ? (
            <strong className={s.used}>
              <Check />
              Checked in
            </strong>
          ) : (
            <>
              <QRCodeCanvas
                size={456}
                style={{ height: 152, width: 152 }}
                marginSize={3}
                value={ticket.id}
                id={ticket.id}
                title="Ticket QR code"
              />
              <div className={s.actions}>
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(ticket.id);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 2200);
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? "Copied" : "Copy ID"}
                </button>
                <button onClick={download}>
                  <Download />
                  Save QR
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </article>
  );
}

export default function Wallet({
  explore,
  paid,
}: {
  explore: () => void;
  paid: string;
}) {
  const [items, setItems] = useState<Ticket[]>(),
    [error, setError] = useState(""),
    [waiting, setWaiting] = useState(!!paid);
  useEffect(() => {
    let live = true;
    async function sync() {
      try {
        const result = await api<Ticket[]>("tickets");
        if (live) {
          setItems(result);
          setError("");
          if (result.some((t) => t.holdId === paid)) setWaiting(false);
        }
      } catch {
        if (live) setError("Cannot refresh tickets right now. Retrying…");
      }
    }
    sync();
    const timer = setInterval(sync, waiting ? 2000 : 10000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [paid, waiting]);
  return (
    <main className={"wrap " + s.wallet}>
      <h1>My tickets</h1>
      <p>
        {error ||
          (waiting
            ? "Waiting for payment confirmation. Expired orders are automatically refunded."
            : items
              ? "Your digital passes on this device."
              : "Loading tickets…")}
      </p>
      {items && !items.length && !waiting ? (
        <div className="empty">
          <TicketIcon />
          <h2>No tickets yet</h2>
          <p>Tickets appear here after checkout.</p>
          <button className="primary" onClick={explore}>
            Discover events
            <ArrowRight size={18} />
          </button>
        </div>
      ) : (
        <div className={s.list}>
          {items?.map((t) => (
            <Pass key={t.id} ticket={t} />
          ))}
        </div>
      )}
    </main>
  );
}
