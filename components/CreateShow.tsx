"use client";

import { useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  Check,
  CircleAlert,
  Link2,
  LoaderCircle,
  MapPin,
  Ticket,
  X,
} from "lucide-react";
import { layout } from "@/db/layout";
import { api } from "@/lib/api";
import { shows } from "@/lib/shows";
import type { Block, Show } from "@/lib/types";
import { TourGuide } from "./TourGuide";
import { Overlay } from "./ShowDetails";
import s from "./CreateShow.module.css";

type Props = {
  guided?: boolean;
  onClose: () => void;
  onPublished: (show: Show) => void;
};
const categories = [...new Set(shows.map((show) => show.category))];
const sizes = [
  { name: "Studio", seats: 24 },
  { name: "Club", seats: 96 },
  { name: "Hall", seats: 288 },
];

function seating(capacity: number, price: number): Block[] {
  if (capacity === 24)
    return [226, 418].map((x, index) => ({
      id: "studio" + index,
      name: index ? "Studio Right" : "Studio Left",
      x,
      y: 196,
      rows: 2,
      cols: 6,
      price,
    }));
  // Start with a flat ticket price. The venue editor can change any section.
  return layout(price)
    .slice(0, capacity === 96 ? 3 : 9)
    .map((block) => ({
      ...block,
      y: capacity === 96 ? 181 : block.y,
      price,
    }));
}

// Keep the form and preview in Eastern wall time regardless of browser zone.
// The server resolves this to an instant and rejects invalid DST transitions.
function easternDay(offset: number) {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(Date.now() + offset * 86_400_000);
}

function displayDate(value: string) {
  const d = new Date(value + "Z");
  if (Number.isNaN(d.getTime())) return "Choose a date";
  return (
    d.toLocaleString("en-US", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }) + " ET"
  );
}

export default function CreateShow({ onClose, onPublished, guided }: Props) {
  const [title, setTitle] = useState("Neon Afterglow");
  const [subtitle, setSubtitle] = useState("One night in Brooklyn");
  const [category, setCategory] = useState("Concerts");
  const [venue, setVenue] = useState("Sunset Hall");
  const [city, setCity] = useState("Brooklyn");
  const [date, setDate] = useState(() => easternDay(14) + "T20:00");
  const [image, setImage] = useState(
    () => shows.find((event) => event.id === "pulse")!.image,
  );
  const [capacity, setCapacity] = useState(24);
  const [price, setPrice] = useState("45");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const request = useRef({ signature: "", key: "", sending: false });

  async function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current.sending) return;
    if ([title, venue, city].some((v) => v.trim().length < 2)) {
      setError("Event name, venue and city each need at least two characters.");
      return;
    }
    const payload = {
      title: title.trim(),
      subtitle: subtitle.trim(),
      city: city.trim(),
      venue: venue.trim(),
      category,
      image,
      date,
      blocks: seating(capacity, Number(price)),
    };
    const signature = JSON.stringify(payload);
    if (signature !== request.current.signature) {
      request.current = { signature, key: crypto.randomUUID(), sending: false };
    }
    request.current.sending = true;
    setPending(true);
    setError("");
    try {
      const show = await api<Show>("publish", {
        ...payload,
        key: request.current.key,
      });
      onPublished(show);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to publish. Try again.",
      );
    } finally {
      request.current.sending = false;
      setPending(false);
    }
  }

  return (
    <Overlay
      title="Create event"
      className={s.dialog}
      close={() => {
        if (!pending) onClose();
      }}
    >
      <form
        onSubmit={publish}
        onChange={() => setError("")}
        aria-busy={pending}
      >
        <header className={s.heading}>
          <h2>Create event</h2>
          <button
            type="button"
            disabled={pending}
            aria-label="Close event creator"
            onClick={onClose}
          >
            <X size={19} />
          </button>
        </header>
        {guided && (
          <TourGuide
            disabled={pending}
            hint="Keep the sample details and select Publish event to get a shared seat map and a guest link."
          />
        )}
        <div className={s.scroll}>
          <fieldset className={s.fields} disabled={pending}>
            <label className={s.wide}>
              Event name
              <input
                required
                minLength={2}
                maxLength={50}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
            <label className={s.wide}>
              Subtitle <small>Optional</small>
              <input
                maxLength={70}
                value={subtitle}
                placeholder="Tour or tagline"
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </label>
            <label>
              Venue
              <input
                required
                minLength={2}
                maxLength={60}
                value={venue}
                onChange={(e) => setVenue(e.target.value)}
              />
            </label>
            <label>
              City
              <input
                required
                minLength={2}
                maxLength={40}
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>
            <label className={s.wide}>
              Date and time <small>Eastern time</small>
              <input
                type="datetime-local"
                required
                min={easternDay(0) + "T00:00"}
                max={easternDay(730) + "T23:59"}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
            <label>
              Category
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {categories.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Price per seat ($)
              <input
                required
                type="number"
                inputMode="numeric"
                min={1}
                max={500}
                step={1}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
              />
            </label>
            <div className={s.wide}>
              Seating plan
              <div className={s.plans} role="group" aria-label="Seating plan">
                {sizes.map((size) => (
                  <button
                    type="button"
                    aria-pressed={capacity === size.seats}
                    key={size.seats}
                    onClick={() => setCapacity(size.seats)}
                  >
                    <b>{size.name}</b>
                    {size.seats} seats
                  </button>
                ))}
              </div>
            </div>
          </fieldset>
          <div className={s.preview}>
            <div className={s.pass}>
              <div
                className={s.art}
                style={{
                  backgroundImage:
                    'linear-gradient(0deg, #16161b, #10101522 80%, #06060a60),url("' +
                    image +
                    '")',
                }}
              >
                <span>
                  <Ticket size={15} />
                  Encore
                </span>
                <div>
                  <h3>{title.trim() || "Your event"}</h3>
                  {subtitle.trim() && <p>{subtitle}</p>}
                </div>
              </div>
              <div className={s.details}>
                <strong>{displayDate(date)}</strong>
                <p>
                  <MapPin size={14} />
                  {[venue.trim(), city.trim()].filter(Boolean).join(" · ") ||
                    "Venue"}
                </p>
              </div>
              <div className={s.stub}>
                <span>{category}</span>
                <span>{capacity} seats</span>
                <b>{price ? "$" + Number(price) : "—"}</b>
              </div>
            </div>
            <fieldset disabled={pending} className={s.artwork}>
              <legend>Cover image</legend>
              <div>
                {shows.map((event) => (
                  <button
                    type="button"
                    key={event.id}
                    onClick={() => setImage(event.image)}
                    aria-pressed={image === event.image}
                    aria-label={"Cover: " + event.title}
                    title={event.title}
                    style={{ backgroundImage: 'url("' + event.image + '")' }}
                  >
                    {image === event.image && <Check size={17} />}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
        </div>
        <footer className={s.footer}>
          {error ? (
            <p className={s.error} role="alert">
              <CircleAlert size={17} />
              {error}
            </p>
          ) : (
            <p>
              <Link2 size={18} />
              Anyone with the link can book. No real payments.
            </p>
          )}
          <button type="submit" disabled={pending}>
            {pending ? "Publishing…" : "Publish event"}
            {pending ? (
              <LoaderCircle size={17} className={s.spinner} />
            ) : (
              <ArrowRight size={18} />
            )}
          </button>
        </footer>
      </form>
    </Overlay>
  );
}
