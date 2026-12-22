"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowRight,
  CalendarDays,
  Check,
  Link2,
  MapPin,
  X,
} from "lucide-react";
import { formatDate } from "@/lib/shows";
import { useLive } from "@/lib/live";
import type { Show, Listing } from "@/lib/types";
import s from "./ShowDetails.module.css";
const notes: Record<string, string> = {
  kai: "A late-night set built around heavy bass, stripped-back vocals and a full live band. The Midnight Frequency tour lands at the Garden for one night.",
  luna: "Luna brings the Blue Hour tour to Brooklyn with a string section, an acoustic interlude and a finale under washes of cobalt light.",
  pulse:
    "A full afternoon of electronic music builds toward a nighttime headline set under the Mirage’s open-air lights.",
  basketball:
    "New York hosts Boston at the Garden. Get in early for warmups and stay for the final buzzer.",
  reece:
    "Marcus takes the stage for a new hour of stand-up about family group chats, life on the road and the things best left unsaid.",
  revolution:
    "A company of singers and dancers tells a story of rebellion and loyalty in this Broadway musical.",
  ayo: "An intimate night of soul with Ayo Ellis and her band inside the restored Kings Theatre.",
  hockey:
    "The Hudson River rivalry returns to Manhattan. Two local teams share the city for a night on the ice.",
  sundown:
    "Guitars, an open sky and a line-up of independent acts on the lawn in Prospect Park.",
};
export function Overlay({
  children,
  close,
  title,
  className,
}: {
  children: ReactNode;
  close: () => void;
  title: string;
  className: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!,
      prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    el.showModal();
    return () => {
      el.close();
      document.body.style.overflow = prev;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={className}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      {children}
    </dialog>
  );
}
export default function ShowDetails({
  show,
  listing,
  favorite,
  open,
  close,
  refresh,
}: {
  show: Show;
  listing?: Listing;
  favorite: ReactNode;
  open: () => void;
  close: () => void;
  refresh: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const [fallback, setFallback] = useState("");
  useLive(show.id, refresh);
  return (
    <Overlay title={show.title + " details"} className={s.dialog} close={close}>
      <article>
        <div
          className={s.photo}
          style={{
            backgroundImage:
              "linear-gradient(180deg,#09090c55,transparent 25%,#131316 100%),url(" +
              show.image +
              ")",
          }}
        >
          <div className={s.nav}>
            <button aria-label="Close event details" onClick={close}>
              <X size={19} />
            </button>
            <button
              onClick={async () => {
                const url = location.origin + "/?event=" + show.id;
                try {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2400);
                } catch {
                  setFallback(url);
                }
              }}
            >
              {copied ? <Check size={16} /> : <Link2 size={16} />}
              {copied ? "Copied" : "Copy link"}
            </button>
            {favorite}
          </div>
          <div>
            <small>{show.category}</small>
            <h2 className={show.published ? s.sharedTitle : undefined}>
              {show.title}
            </h2>
            <strong>{show.subtitle}</strong>
          </div>
        </div>
        <div className={s.body}>
          {fallback && (
            <input
              aria-label="Event link"
              readOnly
              value={fallback}
              onFocus={(e) => e.target.select()}
            />
          )}
          <div>
            <CalendarDays />
            {formatDate(show, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })}{" "}
            ET
          </div>
          <div>
            <MapPin />
            {show.venue} · {show.city}
          </div>
          <p>
            {show.published
              ? "This is a shared demo event. Everyone with the invitation sees the same seats. Checkout is free and issues a scannable demo ticket."
              : notes[show.id]}
          </p>
          {listing && (
            <>
              <h3>
                Ticket prices <span>{listing.available} available</span>
              </h3>
              <div className={s.tiers}>
                {listing.tiers.map((tier) => (
                  <div key={tier.price}>
                    <strong>${tier.price}</strong>
                    <span>
                      {tier.available ? tier.available + " left" : "Sold out"}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
          {show.demand && (
            <p>
              A waiting room is active for this event. Keep your tab open to
              hold your place.
            </p>
          )}
        </div>
        <footer>
          <div>
            {listing?.expiresAt ? (
              "Seats held"
            ) : listing?.available === 0 ? (
              "No seats available"
            ) : (
              <>
                From <b>${listing?.price ?? show.price}</b>
              </>
            )}
          </div>
          <button
            className="primary"
            onClick={open}
            disabled={!listing?.expiresAt && listing?.available === 0}
          >
            {listing?.expiresAt
              ? "Resume checkout"
              : show.demand
                ? "Join queue"
                : "Choose seats"}{" "}
            <ArrowRight size={18} />
          </button>
        </footer>
      </article>
    </Overlay>
  );
}
