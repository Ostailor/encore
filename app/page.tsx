"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  Activity,
  Plus,
  Clock3,
  CalendarRange,
  ArrowUpRight,
  ArrowRight,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Drama,
  Grid2x2,
  Heart,
  MapPin,
  MicVocal,
  Music2,
  Search,
  SlidersHorizontal,
  Tent,
  Trophy,
  X,
  type LucideIcon,
} from "lucide-react";
import { shows, formatDate } from "@/lib/shows";
import {
  TourContext,
  TourButton,
  TourGuide,
  Welcome,
  Recap,
  useMilestones,
} from "@/components/TourGuide";
import { stops, firstVisit, type Stop, tourEvent } from "@/lib/tour";
import type { Show, Listing, Ticket } from "@/lib/types";
import { rememberChannel } from "@/lib/live";
import { api, session, guestTab } from "@/lib/api";
import ShowDetails, { Overlay } from "@/components/ShowDetails";
const CreateShow = dynamic(() => import("@/components/CreateShow"));
const Lab = dynamic(() => import("@/components/RaceLab"));
const Booking = dynamic(() => import("@/components/Booking"));
const Organizer = dynamic(() => import("@/components/Organizer"));
const Wallet = dynamic(() => import("@/components/Wallet"));
const sections = ["Discover", "My tickets", "Saved", "Organizer", "Race lab"];
const categories: [string, LucideIcon][] = [
  ["All events", Grid2x2],
  ["Concerts", Music2],
  ["Sports", Trophy],
  ["Comedy", MicVocal],
  ["Theater", Drama],
  ["Festivals", Tent],
];
const anyPrice = 501;
const featured = [shows[0], shows[1], shows[3], shows[6]];
const cities = ["New York, NY", "Manhattan", "Brooklyn"];
const tabIds = ["discover", "tickets", "saved", "organizer", "lab"];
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
    [price, setPrice] = useState(anyPrice),
    [month, setMonth] = useState("Any month"),
    [all, setAll] = useState(false);
  const [menu, setMenu] = useState(""),
    [mobileSearch, setMobileSearch] = useState(false),
    [paid, setPaid] = useState("");
  const [listings, setListings] = useState<Record<string, Listing>>({});
  const [welcome, setWelcome] = useState(false);
  const [recap, setRecap] = useState(false);
  const [step, setStep] = useState<Stop | null>(null);
  const [tool, setTool] = useState<"Overview" | "Venue builder" | "Check-in">(
    "Overview",
  );
  const [initialTool, setInitialTool] = useState<typeof tool>();
  const [scanTicket, setScanTicket] = useState<Ticket>();
  const [panelKey, setPanelKey] = useState(0);
  const { done, clear } = useMilestones(!!step);
  const [creating, setCreating] = useState(false);
  const [mine, setMine] = useState<Show[]>([]);
  const [focusId, setFocusId] = useState("");
  const [guest, setGuest] = useState(false);
  const [demo, setDemo] = useState(process.env.NEXT_PUBLIC_SHOWCASE === "true");
  const [invitation, setInvitation] = useState("");
  const [routeError, setRouteError] = useState("");
  const [opening, setOpening] = useState(false);
  const revision = useRef(0);
  const catalog = [...mine, ...shows];
  const [supported, setSupported] = useState(
    process.env.NEXT_PUBLIC_SHOWCASE === "true",
  );
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    setGuest(!!guestTab());
    void session()
      .then((state) => {
        setOffline(!!state.offline);
        setDemo(state.demo && !state.offline);
        setSupported(state.demo && !state.stripe);
        if (state.offline) setStep((prev) => (prev === "host" ? null : prev));
      })
      .catch(() => {});
  }, []);
  const [preview, setPreview] = useState<Show>();
  const [agenda, setAgenda] = useState(false);
  const touch = useRef(0);
  const invites = useCallback(
    () => [invitation, ...saved].filter((id) => id.startsWith("show-")),
    [invitation, saved],
  );
  const refresh = useCallback(() => {
    void api<Record<string, Listing>>("listings", { invites: invites() })
      .then(setListings)
      .catch(() => {});
  }, [invites]);
  useEffect(() => {
    if ((tab !== 0 && tab !== 2) || booking) return;
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, 20000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [tab, booking, refresh]);
  const held = catalog.filter((x) => listings[x.id]?.expiresAt);
  const input = useRef<HTMLInputElement>(null);
  const event = featured[slide];
  useEffect(() => {
    let bookmarks: string[] = [];
    try {
      const stored = JSON.parse(
        localStorage.getItem("encore-favorites") || "[]",
      );
      if (Array.isArray(stored))
        bookmarks = stored.filter((id) => typeof id === "string");
      setSaved(bookmarks);
    } catch {}
    const route = () => {
      const seq = ++revision.current;
      const query = new URLSearchParams(location.search);
      const stop = stops.find((s) => s.id === query.get("tour"))?.id;
      const deepLink = [
        "event",
        "show",
        "manage",
        "paid",
        "create",
        "guest",
      ].some((key) => query.has(key));
      const eligible =
        !guestTab() &&
        !deepLink &&
        (!location.hash || location.hash === "#discover");
      setWelcome(
        eligible && (query.get("tour") === "1" || (!stop && firstVisit())),
      );
      setRecap(false);
      setStep(null);
      setScanTicket(undefined);
      setInitialTool(undefined);

      const wanted =
        query.get("event") || query.get("show") || query.get("manage") || "";
      const shared = wanted.startsWith("show-");
      setOpening(shared);
      setInvitation(shared ? wanted : "");
      setRouteError("");
      setCreating(query.has("create") && !guestTab());
      setFocusId(query.get("manage") || "");
      setPaid(query.get("paid") || "");
      setTab(
        query.has("manage")
          ? 3
          : query.has("paid")
            ? 1
            : Math.max(0, tabIds.indexOf(location.hash.slice(1))),
      );
      setPreview(shows.find((s) => s.id === query.get("event")));
      setBooking(shows.find((s) => s.id === query.get("show")));
      if (stop && !deepLink && !guestTab()) visit(stop, undefined, false);
      setMenu("");
      window.scrollTo(0, 0);
      void api<Show[]>("catalog", { invites: [wanted, ...bookmarks] })
        .then((list) => {
          if (seq !== revision.current) return;
          list.forEach(rememberChannel);
          setMine(list);
          if (!shared) return;
          const item = list.find((s) => s.id === wanted);
          if (!item || (query.has("manage") && !item.owned)) {
            setRouteError(
              "This link is unavailable. Check the invitation or return to the browser that published the show.",
            );
            setFocusId("");
            setTab(0);
            return;
          }
          if (query.has("event")) setPreview(item);
          if (query.has("show")) setBooking(item);
        })
        .catch(() => {
          if (shared && seq === revision.current)
            setRouteError("Couldn’t load this show. Refresh to reconnect.");
        })
        .finally(() => {
          if (seq === revision.current) setOpening(false);
        });
    };
    route();
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector("dialog[open]")) return;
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
      if (document.querySelector("dialog[open]")) return;
      if (!(e.target as Element).closest(".pop-anchor")) setMenu("");
    };
    window.addEventListener("popstate", route);
    window.addEventListener("keydown", keys);
    document.addEventListener("pointerdown", away);
    return () => {
      revision.current++;
      window.removeEventListener("popstate", route);
      window.removeEventListener("keydown", keys);
      document.removeEventListener("pointerdown", away);
    };
  }, []);
  function reset() {
    setCategory("All events");
    setSort("Trending");
    setPrice(anyPrice);
    setMonth("Any month");
    setCity(cities[0]);
    setSearch("");
    setAgenda(false);
    setAll(false);
  }
  function visit(id: Stop, ticket?: Ticket, push = true) {
    const nextTab =
      id === "race" ? 4 : id === "seats" ? 0 : id === "wallet" ? 1 : 3;
    const targetTool =
      id === "gate"
        ? "Check-in"
        : id === "builder"
          ? "Venue builder"
          : "Overview";
    setTab(nextTab);
    reset();
    setWelcome(false);
    setRecap(false);
    setOpening(false);
    setRouteError("");
    setPreview(undefined);
    setPaid("");
    setFocusId("");
    setMenu("");
    setMobileSearch(false);
    setScanTicket(ticket);
    setInitialTool(targetTool);
    setTool(targetTool);
    setPanelKey((prev) => prev + 1);
    setBooking(
      id === "seats" ? shows.find((s) => s.id === "pulse") : undefined,
    );
    setCreating(id === "host");
    setStep(id);
    if (push) history.pushState(null, "", "/?tour=" + id);
    window.scrollTo(0, 0);
  }
  function startTour() {
    clear();
    if (new URLSearchParams(location.search).get("tour") === "1")
      history.replaceState(null, "", "/");
    visit("race");
  }
  function exitTour() {
    setStep(null);
    const url = new URL(location.href);
    if (!url.searchParams.has("tour")) return;
    url.searchParams.delete("tour");
    if (booking) url.searchParams.set("show", booking.id);
    if (creating) url.searchParams.set("create", "1");
    if (tab) url.hash = tabIds[tab];
    history.replaceState(null, "", url);
  }
  function finishTour() {
    if (creating) {
      setCreating(false);
      history.replaceState(null, "", "/#organizer");
    }
    exitTour();
    setRecap(true);
  }
  function scan(ticket: Ticket) {
    if (step === "wallet") {
      visit("gate", ticket);
      return;
    }
    go(3);
    setScanTicket(ticket);
    setInitialTool("Check-in");
    setTool("Check-in");
    setPanelKey((key) => key + 1);
  }
  function manage(show: Show) {
    if (step === "host") tourEvent("published");
    revision.current++;
    rememberChannel(show);
    setMine((prev) => [show, ...prev.filter((x) => x.id !== show.id)]);
    setCreating(false);
    setFocusId(show.id);
    setPreview(undefined);
    setTab(3);
    setMenu("");
    reset();
    if (location.search.includes("create") || step === "host")
      history.replaceState(null, "", "/#organizer");
    history.pushState(null, "", "/?manage=" + show.id + "#organizer");
    window.scrollTo(0, 0);
  }
  function syncFocus(id: string) {
    setFocusId(id);
    if (!booking)
      history.replaceState(
        null,
        "",
        id ? "/?manage=" + id + "#organizer" : "/#organizer",
      );
  }
  function go(i: number) {
    setWelcome(false);
    setRecap(false);
    setStep(null);
    setScanTicket(undefined);
    setInitialTool(undefined);
    setCreating(false);
    setFocusId("");
    setOpening(false);
    setRouteError("");
    reset();
    setMenu("");
    setTab(i);
    setPreview(undefined);
    if (i === 0) setSlide(0);
    setPaid("");
    setBooking(undefined);
    setMobileSearch(false);
    history.pushState(null, "", i ? "/#" + tabIds[i] : "/");
    window.scrollTo(0, 0);
  }
  function details(show: Show) {
    setMenu("");
    setPreview(show);
    history.pushState(null, "", "/?event=" + show.id + location.hash);
  }
  function closeDetails() {
    setPreview(undefined);
    history.replaceState(null, "", "/" + location.hash);
  }
  function open(show: Show) {
    if (step === "gate" || step === "builder") {
      visit("seats");
      return;
    }
    if (show.published) setInvitation(show.id);
    setPreview(undefined);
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
          try {
            localStorage.setItem("encore-favorites", JSON.stringify(next));
          } catch {
            /* Session-only favorites in restricted browser contexts. */
          }
        }}
      >
        <Heart size={21} fill={active ? "currentColor" : "none"} />
      </button>
    );
  }
  const filters =
    price < anyPrice || month !== "Any month" || sort !== "Trending";
  const filtering =
    filters ||
    city !== cities[0] ||
    category !== "All events" ||
    !!search.trim();
  const items = (
    tab === 2 || filtering || all || agenda
      ? catalog
      : catalog.filter((s) => s.id !== event.id)
  )
    .map((s) => ({ ...s, price: listings[s.id]?.price ?? s.price }))
    .filter(
      (s) =>
        (tab !== 2 || saved.includes(s.id)) &&
        (category === "All events" || s.category === category) &&
        (!city ||
          city === cities[0] ||
          s.city === (city === "Manhattan" ? "New York" : city)) &&
        (price === anyPrice || s.price <= price) &&
        (month === "Any month" ||
          formatDate(s, { month: "long", year: "numeric" }) === month) &&
        [s.title, s.venue, s.city, s.category, s.subtitle]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    );
  if (sort === "Lowest price") items.sort((a, b) => a.price - b.price);
  if (agenda || sort === "Soonest")
    items.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
  const toggle = (m: string) => setMenu(menu === m ? "" : m);
  const hero = !tab && !all && !search && !agenda && city === cities[0];
  const activeFilters = [
    ...(month !== "Any month"
      ? [{ label: month, remove: () => setMonth("Any month") }]
      : []),
    ...(price < anyPrice
      ? [{ label: "Up to $" + price, remove: () => setPrice(anyPrice) }]
      : []),
    ...(sort !== "Trending"
      ? [{ label: sort, remove: () => setSort("Trending") }]
      : []),
    ...(city !== cities[0]
      ? [
          {
            label: city,
            remove: () => {
              setCity(cities[0]);
              setAll(false);
            },
          },
        ]
      : []),
  ];

  const tourEnabled = supported && !guest;
  const active = tourEnabled ? step : null;
  const organizerHint =
    tool === "Check-in"
      ? done.includes("duplicate")
        ? "Duplicate blocked. Check the attendance count, then try editing a venue."
        : done.includes("admitted") || scanTicket?.checkedIn
          ? "Select “Try duplicate” to see the server reject a second scan of this ticket."
          : scanTicket
            ? "Select “Check in” to admit this pass. No camera needed."
            : "Pick a wallet ticket and check it in, or get a demo ticket first."
      : tool === "Venue builder"
        ? done.includes("edited")
          ? "Select Undo to restore your layout. Open Event stats to compare sales by section."
          : "Drag a section onto another one. Overlapping layouts can’t be published."
        : focusId && step === "host"
          ? "Book in the guest window, then open “View history” here to see the hold and sale."
          : done.includes("overview")
            ? "Select a section to inspect its sales. Return to Venue builder to edit the layout."
            : "Compare revenue and attendance, then open an event to inspect each section.";
  return (
    <TourContext.Provider
      value={{
        step: active,
        jump: visit,
        exit: exitTour,
        finish: finishTour,
        offline,
      }}
    >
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
                hidden={guest && i === 3}
                key={s}
                aria-current={tab === i ? "page" : undefined}
                className={
                  (tab === i ? "current " : "") + (i === 4 ? "lablink" : "")
                }
                onClick={() => go(i)}
              >
                {i === 4 && <Activity size={16} />}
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
              placeholder="Search events"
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
                      setAll(false);
                    }}
                  >
                    {c}
                    {c === city && <Check size={16} />}
                  </button>
                ))}
              </div>
            )}
          </div>
          {tourEnabled && !active && (
            <TourButton
              open={() => {
                setMenu("");
                setWelcome(true);
              }}
            />
          )}
          {demo && !guest && tab !== 3 && (
            <button
              className="create-show"
              onClick={() => {
                exitTour();
                setCreating(true);
              }}
            >
              <Plus size={17} />
              Create event
            </button>
          )}
          {guest && <span className="guest-pill">Guest</span>}
        </div>
      </header>
      {guest && (
        <div className="guest-notice">
          Guest window · Shop independently from the host.{" "}
          <button
            onClick={() => {
              sessionStorage.removeItem("encore-guest");
              location.assign("/");
            }}
          >
            Exit guest mode
          </button>
        </div>
      )}
      {routeError && (
        <div role="alert" className="offline-label">
          {routeError} <button onClick={() => go(0)}>Dismiss</button>
        </div>
      )}
      {opening && (
        <div className="opening-event" role="status">
          Opening event…
        </div>
      )}
      {offline && (
        <div className="offline-label" role="status">
          Browser demo · Changes stay on this device. Shared events require a
          connection.{" "}
          <button onClick={() => location.assign("/?connect=1")}>
            Reconnect
          </button>
        </div>
      )}
      {active && !creating && !booking && tab === 3 && (
        <TourGuide
          hint={organizerHint}
          done={
            step === "host"
              ? !!focusId
              : step === "gate"
                ? done.includes("duplicate")
                : done.includes("edited") || done.includes("overview")
          }
        />
      )}
      {hero && (
        <section
          className="hero"
          aria-label="Featured events"
          onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
          onTouchEnd={(e) => {
            const dx = e.changedTouches[0].clientX - touch.current;
            if (Math.abs(dx) > 70)
              setSlide(
                (slide + (dx > 0 ? -1 : 1) + featured.length) % featured.length,
              );
          }}
        >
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
                <button
                  className="info-button"
                  aria-label="Event details"
                  onClick={() => details(event)}
                >
                  Event details <ArrowUpRight size={16} />
                </button>
              </div>
            </div>
            <div className="carousel">
              <div className="dots">
                {featured.map((s, i) => (
                  <button
                    aria-label={"Show " + s.title}
                    key={s.id}
                    onClick={() => setSlide(i)}
                    aria-pressed={slide === i}
                    style={{ backgroundImage: "url(" + s.image + ")" }}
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
      {tab === 4 ? (
        <Lab guided={active === "race"} />
      ) : tab === 3 ? (
        <Organizer
          key={panelKey}
          scanTicket={scanTicket}
          initialTool={initialTool}
          onToolChange={setTool}
          catalog={catalog}
          onCreate={() => (active ? visit("host") : setCreating(true))}
          onBook={open}
          focusId={focusId}
          onFocusChange={syncFocus}
        />
      ) : tab === 1 ? (
        <Wallet
          guided={active === "wallet"}
          onScan={scan}
          explore={() => (active ? visit("seats") : go(0))}
          paid={paid}
        />
      ) : (
        <main className={"wrap catalog" + (hero ? "" : " standalone")}>
          {held.map((show) => (
            <button key={show.id} className="resume" onClick={() => open(show)}>
              <Clock3 size={18} />
              <strong>{show.title}</strong>
              <span>
                Seats held until{" "}
                {new Date(listings[show.id].expiresAt!).toLocaleTimeString(
                  "en-US",
                  { hour: "numeric", minute: "2-digit", second: "2-digit" },
                )}
              </span>
              <b>Resume checkout</b>
              <ArrowRight size={17} />
            </button>
          ))}
          {tab === 0 && (
            <div className="tools">
              <div className="categories">
                {categories.map(([name, Icon]) => (
                  <button
                    key={name}
                    aria-pressed={category === name}
                    onClick={() => {
                      setCategory(name);
                      if (name !== "All events") setAll(false);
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
                  aria-label="Filters"
                  aria-expanded={menu === "filter"}
                  className={filters ? "set" : ""}
                >
                  <SlidersHorizontal size={17} />
                  <span>Filters</span>
                </button>
                {menu === "filter" && (
                  <Overlay
                    title="Filters"
                    close={() => setMenu("")}
                    className="filter-dialog"
                  >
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
                      {!agenda && (
                        <label>
                          Sort by
                          <select
                            value={sort}
                            onChange={(e) => setSort(e.target.value)}
                          >
                            {["Trending", "Soonest", "Lowest price"].map(
                              (s) => (
                                <option key={s}>{s}</option>
                              ),
                            )}
                          </select>
                        </label>
                      )}
                      <label>
                        Location
                        <select
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                        >
                          {cities.map((c) => (
                            <option key={c}>{c}</option>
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
                            ...new Set(
                              [...catalog]
                                .sort(
                                  (a, b) =>
                                    Date.parse(a.date) - Date.parse(b.date),
                                )
                                .map((s) =>
                                  formatDate(s, {
                                    month: "long",
                                    year: "numeric",
                                  }),
                                ),
                            ),
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        {price === anyPrice
                          ? "Any starting price"
                          : "Starting price up to $" + price}
                        <input
                          type="range"
                          min="1"
                          max={anyPrice}
                          step="1"
                          value={price}
                          onChange={(e) => setPrice(+e.target.value)}
                        />
                      </label>
                      <div className="title-row">
                        <button onClick={reset}>Reset</button>
                        <button className="primary" onClick={() => setMenu("")}>
                          Show {items.length}{" "}
                          {items.length === 1 ? "event" : "events"}
                        </button>
                      </div>
                    </div>
                  </Overlay>
                )}
              </div>
            </div>
          )}
          {!tab && activeFilters.length > 0 && (
            <div className="filtertags">
              {activeFilters.map((f) => (
                <button key={f.label} onClick={f.remove}>
                  {f.label}
                  <X size={14} />
                </button>
              ))}
              <button onClick={reset}>Clear all</button>
            </div>
          )}
          <div className="title-row heading">
            <h2>
              {tab === 2
                ? "Saved events"
                : search
                  ? "Search results"
                  : agenda
                    ? "Event calendar"
                    : category !== "All events"
                      ? category
                      : city !== cities[0]
                        ? "Events in " + city
                        : all || filtering
                          ? "All events"
                          : "Trending now"}
            </h2>
            <div className="heading-actions">
              {!tab && (
                <button
                  onClick={() => {
                    setAgenda(!agenda);
                    if (!agenda) setSort("Trending");
                  }}
                >
                  {agenda ? <Grid2x2 size={16} /> : <CalendarRange size={16} />}
                  {agenda ? "Grid" : "Calendar"}
                </button>
              )}
              {!tab && !filtering && !agenda ? (
                <button
                  onClick={() => {
                    setAll(!all);
                    window.scrollTo(0, 0);
                  }}
                >
                  {all ? "Featured events" : "View all"}{" "}
                  <ArrowRight size={17} />
                </button>
              ) : (
                <span>
                  {items.length} {items.length === 1 ? "event" : "events"}
                </span>
              )}
            </div>
          </div>
          <div className={agenda ? "agenda" : "cards"}>
            {items.map((s) => (
              <article className="show" key={s.id}>
                <button
                  onClick={() => details(s)}
                  aria-label={"Event details for " + s.title}
                >
                  <div className="cover">
                    <img src={s.image} alt="" />
                    <time dateTime={s.date}>
                      {formatDate(s, { month: "short" })}
                      <b>{formatDate(s, { day: "2-digit" })}</b>
                    </time>
                  </div>
                  <div className="showtext">
                    <h3>{s.title}</h3>
                    {agenda && (
                      <div className="agendadate">
                        {when(s)} ·{" "}
                        {formatDate(s, { hour: "numeric", minute: "2-digit" })}
                      </div>
                    )}
                    <p>
                      {s.venue} · {s.city}
                    </p>
                  </div>
                  <div className="price">
                    {listings[s.id]?.expiresAt ? (
                      "On hold"
                    ) : listings[s.id]?.available === 0 ? (
                      "Sold out"
                    ) : (
                      <>
                        From <strong>${s.price}</strong>
                      </>
                    )}
                    {s.demand && <small>High demand</small>}
                    <ArrowUpRight size={16} />
                  </div>
                </button>
                {favorite(s)}
                {s.published && (
                  <span className="unlisted">
                    {s.owned ? "Your event" : "Invited"}
                  </span>
                )}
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
      {creating && demo && !guest && (
        <CreateShow
          guided={active === "host"}
          onClose={() => {
            setCreating(false);
            if (active === "host") {
              setStep(null);
              history.replaceState(null, "", "/#organizer");
            }
            if (location.search.includes("create"))
              history.replaceState(null, "", "/" + location.hash);
          }}
          onPublished={manage}
        />
      )}
      {preview && (
        <ShowDetails
          show={preview}
          listing={listings[preview.id]}
          refresh={refresh}
          favorite={favorite(preview)}
          open={() => open(preview)}
          close={closeDetails}
        />
      )}
      {booking && (
        <Booking
          key={booking.id}
          guided={active === "seats"}
          show={booking}
          onClose={() => {
            if (active === "seats") setStep(null);
            setBooking(undefined);
            history.replaceState(
              null,
              "",
              (tab === 3 && focusId ? "/?manage=" + focusId : "/") +
                location.hash,
            );
            refresh();
          }}
          onWallet={() => (active === "seats" ? visit("wallet") : go(1))}
          returnToHost={booking.owned && tab === 3}
        />
      )}
      {welcome && tourEnabled && !booking && !preview && !creating && (
        <Welcome
          offline={offline}
          close={() => {
            setWelcome(false);
            if (location.search === "?tour=1")
              history.replaceState(null, "", "/");
          }}
          start={startTour}
        />
      )}
      {recap && (
        <Recap done={done} close={() => setRecap(false)} restart={startTour} />
      )}
    </TourContext.Provider>
  );
}
