"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Drama,
  Grid2x2,
  Heart,
  LayoutDashboard,
  MapPin,
  MicVocal,
  Music2,
  Search,
  SlidersHorizontal,
  Tent,
  Ticket,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import { shows, formatDate } from "@/lib/shows";
import type { Show } from "@/lib/types";
import { api } from "@/lib/api";
const Booking = dynamic(() => import("@/components/Booking"));
const Organizer = dynamic(() => import("@/components/Organizer"));
const Wallet = dynamic(() => import("@/components/Wallet"));
const sections = ["Discover", "My tickets", "Saved", "Organizer"];
const categories: [string, LucideIcon][] = [
  ["All events", Grid2x2],
  ["Concerts", Music2],
  ["Sports", Trophy],
  ["Comedy", MicVocal],
  ["Theater", Drama],
  ["Festivals", Tent],
];
const featured = [shows[0], shows[1], shows[3], shows[6]];
const cities = ["New York, NY", "Manhattan", "Brooklyn"];
const tabIds = ["discover", "tickets", "saved", "organizer"];
const when = (s: Show) =>
  formatDate(s, { weekday: "short", month: "short", day: "numeric" });
function Logo() {
  return (
    <span className="wordmark">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none" aria-hidden>
        <g
          transform="skewX(-17) translate(6 0)"
          strokeWidth="5"
          strokeLinecap="round"
          stroke="currentColor"
        >
          <path d="M4 16v7M11 9v20M18 4v27M25 9v16M32 13v7" />
        </g>
      </svg>
      Encore
    </span>
  );
}
export default function Home() {
  const [tab, setTab] = useState(0),
    [slide, setSlide] = useState(0),
    [booking, setBooking] = useState<Show>(),
    [saved, setSaved] = useState<string[]>([]);
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("All events"),
    [city, setCity] = useState(cities[0]),
    [sort, setSort] = useState("Trending"),
    [price, setPrice] = useState(150),
    [month, setMonth] = useState("Any month"),
    [all, setAll] = useState(false);
  const [menu, setMenu] = useState(""),
    [mobileSearch, setMobileSearch] = useState(false),
    [paid, setPaid] = useState("");
  const [prices, setPrices] = useState<Record<string, number>>({});
  useEffect(() => {
    if (tab === 0 || tab === 2)
      void api<Record<string, number>>("prices")
        .then(setPrices)
        .catch(() => {});
  }, [tab]);
  const input = useRef<HTMLInputElement>(null);
  const event = featured[slide];
  useEffect(() => {
    try {
      setSaved(JSON.parse(localStorage.getItem("encore-favorites") || "[]"));
    } catch {}
    const route = () => {
      const query = new URLSearchParams(location.search);
      setPaid(query.get("paid") || "");
      setTab(
        query.has("paid")
          ? 1
          : Math.max(0, tabIds.indexOf(location.hash.slice(1))),
      );
      setBooking(shows.find((s) => s.id === query.get("show")));
      setMenu("");
      window.scrollTo(0, 0);
    };
    route();
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setMobileSearch(true);
        requestAnimationFrame(() => input.current?.focus());
      }
      if (e.key === "Escape") {
        setMenu("");
        setMobileSearch(false);
        input.current?.blur();
      }
    };
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".pop-anchor")) setMenu("");
    };
    window.addEventListener("popstate", route);
    window.addEventListener("keydown", keys);
    document.addEventListener("pointerdown", away);
    return () => {
      window.removeEventListener("popstate", route);
      window.removeEventListener("keydown", keys);
      document.removeEventListener("pointerdown", away);
    };
  }, []);
  function reset() {
    setCategory("All events");
    setSort("Trending");
    setPrice(150);
    setMonth("Any month");
    setCity(cities[0]);
    setSearch("");
    setAll(false);
  }
  function go(i: number) {
    reset();
    setMenu("");
    setTab(i);
    setPaid("");
    setBooking(undefined);
    setMobileSearch(false);
    history.pushState(null, "", i ? "/#" + tabIds[i] : "/");
    window.scrollTo(0, 0);
  }
  function open(show: Show) {
    setBooking(show);
    history.pushState(null, "", "/?show=" + show.id + location.hash);
  }
  function favorite(s: Show) {
    const active = saved.includes(s.id);
    return (
      <button
        className={"favorite" + (active ? " liked" : "")}
        aria-label={(active ? "Remove from saved: " : "Save ") + s.title}
        aria-pressed={active}
        onClick={() => {
          const next = active
            ? saved.filter((id) => id !== s.id)
            : [...saved, s.id];
          setSaved(next);
          localStorage.setItem("encore-favorites", JSON.stringify(next));
        }}
      >
        <Heart size={21} fill={active ? "currentColor" : "none"} />
      </button>
    );
  }
  const filters = price < 150 || month !== "Any month" || sort !== "Trending";
  const filtering =
    filters ||
    city !== cities[0] ||
    category !== "All events" ||
    !!search.trim();
  const items = (tab === 2 || filtering || all ? shows : shows.slice(1))
    .map((s) => ({ ...s, price: prices[s.id] ?? s.price }))
    .filter(
      (s) =>
        (tab !== 2 || saved.includes(s.id)) &&
        (category === "All events" || s.category === category) &&
        (!city ||
          city === cities[0] ||
          s.city === (city === "Manhattan" ? "New York" : city)) &&
        (price === 150 || s.price <= price) &&
        (month === "Any month" || formatDate(s, { month: "long" }) === month) &&
        [s.title, s.venue, s.city, s.category, s.subtitle]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  if (sort === "Lowest price") items.sort((a, b) => a.price - b.price);
  if (sort === "Soonest") items.sort((a, b) => a.date.localeCompare(b.date));
  const toggle = (m: string) => setMenu(menu === m ? "" : m);
  const hero = !tab && !all && !search;
  return (
    <>
      <header className={"header" + (mobileSearch ? " searching" : "")}>
        <div className="wrap top">
          <button
            className="brand"
            onClick={() => go(0)}
            aria-label="Encore home"
          >
            <Logo />
          </button>
          <nav>
            {sections.map((s, i) => (
              <button
                key={s}
                className={tab === i ? "current" : ""}
                onClick={() => go(i)}
              >
                {s}
              </button>
            ))}
          </nav>
          <button
            className="mobile-glass"
            aria-label="Search events"
            onClick={() => {
              setMobileSearch(true);
              requestAnimationFrame(() => input.current?.focus());
            }}
          >
            <Search />
          </button>
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              aria-label="Search artists, events, venues"
              placeholder="Search artists, events, venues"
              ref={input}
              value={search}
              onChange={(e) => {
                if (tab !== 0) go(0);
                setSearch(e.target.value);
                setMobileSearch(true);
                setAll(false);
                window.scrollTo(0, 0);
              }}
            />
            {!search && <kbd>⌘ K</kbd>}
            <button
              aria-label="Close search"
              onClick={() => {
                setSearch("");
                setMobileSearch(false);
              }}
            >
              <X size={18} />
            </button>
          </label>
          <div className="pop-anchor location">
            <button className="city" onClick={() => toggle("city")}>
              <MapPin size={18} />
              {city}
              <ChevronDown size={15} />
            </button>
            {menu === "city" && (
              <div className="popover">
                <strong>Browse events in</strong>
                {cities.map((c) => (
                  <button
                    key={c}
                    onClick={() => {
                      go(0);
                      setCity(c);
                      setAll(c !== cities[0]);
                    }}
                  >
                    {c}
                    {c === city && <Check size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="pop-anchor profile">
            <button
              aria-label="Account menu"
              className="avatar"
              onClick={() => toggle("profile")}
            >
              OT
            </button>
            {menu === "profile" && (
              <div className="popover">
                <strong>Guest profile</strong>
                <small>Tickets and saved events stay in this browser.</small>
                <button onClick={() => go(1)}>
                  My tickets
                  <Ticket size={16} />
                </button>
                <button onClick={() => go(2)}>
                  Saved
                  <Heart size={16} />
                </button>
                <button onClick={() => go(3)}>
                  Organizer
                  <LayoutDashboard size={16} />
                </button>
              </div>
            )}
          </div>
        </div>
      </header>
      {hero && (
        <section className="hero" aria-label="Featured events">
          <img
            className={"backdrop " + (slide ? "alt" : "")}
            key={slide}
            src={event.image}
            fetchPriority="high"
            alt=""
          />
          <div className="wrap hero-inner">
            <div className="hero-info" key={event.id}>
              <div className="eyebrow">
                <span />
                Featured event
              </div>
              <h1>{event.title}</h1>
              <div className="subtitle">{event.subtitle}</div>
              <div className="details">
                <span>
                  <CalendarDays />
                  {when(event)} ·{" "}
                  {formatDate(event, { hour: "numeric", minute: "2-digit" })}
                </span>
                <i />
                <span>
                  <MapPin />
                  {event.venue}
                </span>
              </div>
              <div className="actions">
                <button className="primary" onClick={() => open(event)}>
                  Get tickets <ArrowRight size={19} />
                </button>
                {favorite(event)}
              </div>
            </div>
            <div className="carousel">
              <div className="dots">
                {featured.map((s, i) => (
                  <button
                    aria-label={"Show " + s.title}
                    key={s.id}
                    onClick={() => setSlide(i)}
                    className={slide === i ? "active" : ""}
                  />
                ))}
              </div>
              <button
                aria-label="Previous event"
                onClick={() =>
                  setSlide((slide + featured.length - 1) % featured.length)
                }
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next event"
                onClick={() => setSlide((slide + 1) % featured.length)}
              >
                <ChevronRight />
              </button>
            </div>
          </div>
        </section>
      )}
      {tab === 3 ? (
        <Organizer />
      ) : tab === 1 ? (
        <Wallet explore={() => go(0)} paid={paid} />
      ) : (
        <main className={"wrap catalog" + (hero ? "" : " standalone")}>
          {tab === 0 && (
            <div className="tools">
              <div className="categories">
                {categories.map(([name, Icon]) => (
                  <button
                    key={name}
                    aria-pressed={category === name}
                    onClick={() => {
                      setCategory(name);
                      setAll(false);
                    }}
                  >
                    <Icon size={17} />
                    {name}
                  </button>
                ))}
              </div>
              <div className="pop-anchor filter">
                <button
                  onClick={() => toggle("filter")}
                  className={filters ? "set" : ""}
                >
                  <SlidersHorizontal size={17} />
                  <span>Filters</span>
                </button>
                {menu === "filter" && (
                  <div className="popover">
                    <div className="title-row">
                      <strong>Filters</strong>
                      <button
                        aria-label="Close filters"
                        onClick={() => setMenu("")}
                      >
                        <X size={18} />
                      </button>
                    </div>
                    <label>
                      Sort by
                      <select
                        value={sort}
                        onChange={(e) => setSort(e.target.value)}
                      >
                        {["Trending", "Soonest", "Lowest price"].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Event date
                      <select
                        value={month}
                        onChange={(e) => setMonth(e.target.value)}
                      >
                        {[
                          "Any month",
                          "March",
                          "April",
                          "May",
                          "June",
                          "July",
                        ].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      {price === 150
                        ? "Any starting price"
                        : "Starting price up to $" + price}
                      <input
                        type="range"
                        min="40"
                        max="150"
                        step="5"
                        value={price}
                        onChange={(e) => setPrice(+e.target.value)}
                      />
                    </label>
                    <div className="title-row">
                      <button onClick={reset}>Reset</button>
                      <button className="primary" onClick={() => setMenu("")}>
                        Show {items.length} events
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
          <div className="title-row heading">
            <h2>
              {tab === 2
                ? "Saved events"
                : search
                  ? "Search results"
                  : category !== "All events"
                    ? category
                    : city !== cities[0]
                      ? "Events in " + city
                      : all || filtering
                        ? "All events"
                        : "Trending now"}
            </h2>
            {!tab && !filtering ? (
              <button onClick={() => setAll(!all)}>
                {all ? "Featured events" : "View all"} <ArrowRight size={17} />
              </button>
            ) : (
              <span>
                {items.length} {items.length === 1 ? "event" : "events"}
              </span>
            )}
          </div>
          <div className="cards">
            {items.map((s) => (
              <article className="show" key={s.id}>
                <button
                  onClick={() => open(s)}
                  aria-label={"Get tickets for " + s.title}
                >
                  <div className="cover">
                    <img src={s.image} alt="" />
                    <time dateTime={s.date}>
                      {formatDate(s, { month: "short" })}
                      <b>{formatDate(s, { day: "2-digit" })}</b>
                    </time>
                  </div>
                  <h3>{s.title}</h3>
                  <p>
                    {s.venue} · {s.city}
                  </p>
                  <div className="price">
                    From <strong>${s.price}</strong>
                  </div>
                </button>
                {favorite(s)}
              </article>
            ))}
          </div>
          {!items.length && (
            <div className="empty">
              {tab === 2 ? <Heart /> : <Search />}
              <h2>
                {tab === 2 ? "Save your next night out" : "No matching events"}
              </h2>
              <p>
                {tab === 2
                  ? "Tap a heart to keep an event here."
                  : "Try another artist, date, or price range."}
              </p>
              <button className="primary" onClick={() => go(0)}>
                Explore events
                <ArrowRight size={17} />
              </button>
            </div>
          )}
        </main>
      )}
      {booking && (
        <Booking
          key={booking.id}
          show={booking}
          onClose={() => {
            setBooking(undefined);
            history.replaceState(null, "", "/" + location.hash);
          }}
          onWallet={() => go(1)}
        />
      )}
    </>
  );
}
