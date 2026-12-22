"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  CirclePlay,
  Check,
  X,
  ArrowUpRight,
} from "lucide-react";
import { Overlay } from "./ShowDetails";
import {
  stops,
  type Stop,
  type TourEvent,
  eventName,
  rememberChoice,
} from "@/lib/tour";
import s from "./TourGuide.module.css";

type State = {
  step: Stop | null;
  jump: (id: Stop) => void;
  exit: () => void;
  finish: () => void;
  offline: boolean;
};
export const TourContext = createContext<State | null>(null);

export function useMilestones(active: boolean) {
  const [done, setDone] = useState<TourEvent[]>([]);
  useEffect(() => {
    if (!active) return;
    function report(e: Event) {
      const name = (e as CustomEvent<TourEvent>).detail;
      setDone((prev) => (prev.includes(name) ? prev : [...prev, name]));
    }
    window.addEventListener(eventName, report);
    return () => window.removeEventListener(eventName, report);
  }, [active]);
  return { done, clear: () => setDone([]) };
}

export function TourGuide({
  hint,
  done: performed,
  disabled = false,
  onNext,
}: {
  hint: string;
  done?: boolean;
  disabled?: boolean;
  onNext?: () => void;
}) {
  const state = useContext(TourContext);
  if (!state?.step) return null;
  const { step, jump, exit, finish, offline } = state;
  const list = offline ? stops.filter((stop) => stop.id !== "host") : stops;
  const index = list.findIndex((stop) => stop.id === step);
  if (index < 0) return null;
  const next = list[index + 1];
  const last = !next;
  return (
    <aside className={s.guide} aria-label="Demo tour">
      <div className={s.guideInner}>
        <div className={s.copy}>
          <div className={s.line}>
            <label className={s.chooser} title="Jump to any stop">
              <span className={s.count}>
                Tour {index + 1}/{list.length}
              </span>
              <b>{list[index].title}</b>
              <ChevronDown size={15} />
              <select
                aria-label="Jump to tour stop"
                value={step}
                disabled={disabled}
                onChange={(e) => jump(e.target.value as Stop)}
              >
                {list.map(({ id, title }, i) => (
                  <option key={id} value={id}>
                    {i + 1}. {title}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <span className={s.hint} aria-live="polite">
            {hint}
          </span>
        </div>
        <div className={s.buttons}>
          {index > 0 && (
            <button
              type="button"
              aria-label="Previous tour stop"
              title="Previous stop"
              disabled={disabled}
              onClick={() => jump(list[index - 1].id)}
            >
              <ChevronLeft size={18} />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            className={s.next}
            data-done={!!performed}
            onClick={last ? finish : (onNext ?? (() => jump(next.id)))}
          >
            {last ? "Finish" : performed ? "Next" : "Skip"}{" "}
            <ArrowRight size={15} />
          </button>
          <button
            type="button"
            aria-label="Exit tour"
            title="Exit tour"
            disabled={disabled}
            onClick={exit}
          >
            <X size={17} />
          </button>
        </div>
      </div>
      <div className={s.progress} aria-hidden>
        {list.map(({ id }, i) => (
          <i key={id} data-active={i <= index} />
        ))}
      </div>
    </aside>
  );
}

// The two stubs echo the actual wallet without including a scannable code.
function Stubs() {
  return (
    <div className={s.stubs} aria-hidden>
      <svg width="182" height="92" viewBox="0 0 182 92" fill="none">
        <defs>
          <linearGradient id="foil-tour">
            <stop stopColor="#A998FF" />
            <stop offset=".46" stopColor="#bce7ff" />
            <stop offset=".85" stopColor="#ffd7df" />
            <stop offset="1" stopColor="#ffe697" />
          </linearGradient>
          <linearGradient id="citrus-tour" x2="1" y2="1">
            <stop stopColor="#ff9871" />
            <stop offset=".6" stopColor="#ff6335" />
            <stop offset="1" stopColor="#ec411c" />
          </linearGradient>
        </defs>
        {["foil-tour", "citrus-tour"].map((id, i) => (
          <g
            key={id}
            transform={
              i
                ? "translate(18 34) rotate(-12 54 25)"
                : "translate(60 16) rotate(15 54 25)"
            }
          >
            <path
              d="M7 0H101Q108 0 108 7V20a5 5 0 0 0 0 10V43Q108 50 101 50H7Q0 50 0 43V30a5 5 0 0 0 0-10V7Q0 0 7 0"
              fill={"url(#" + id + ")"}
              stroke="#ffffff55"
            />
            <path d="M75 2V48" stroke="#21161b88" strokeDasharray="3 2" />
            {[1, 3, 6, 9, 11, 14, 17].map((x, j) => (
              <path
                key={x}
                d={"M" + (78 + x) + " 8v34"}
                stroke="#241b22"
                strokeWidth={j % 2 ? 1 : 1.9}
              />
            ))}
            <path
              d="M12 23v6m6-13v18m6-23v27m6-20v14m6-10v5"
              transform="skewX(-16) translate(9 0)"
              stroke="#241b22"
              strokeWidth="4.1"
              strokeLinecap="round"
            />
            <path
              d="M47 17h18m-18 6h11m-11 11h18"
              stroke="#241b22"
              strokeWidth="2"
            />
          </g>
        ))}
      </svg>
    </div>
  );
}
export function Welcome({
  close,
  start,
  offline,
}: {
  close: () => void;
  start: () => void;
  offline: boolean;
}) {
  const begin = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    begin.current?.focus({ preventScroll: true });
  }, []);
  function dismiss() {
    rememberChoice("explore");
    close();
  }
  return (
    <Overlay className={s.welcome} title="Welcome to Encore" close={dismiss}>
      <section>
        <button
          type="button"
          className={s.dismiss}
          aria-label="Close welcome"
          onClick={dismiss}
        >
          <X size={18} />
        </button>
        <Stubs />
        <h2>See Encore in action</h2>
        <p>
          {offline
            ? "Replay a seat race, preview the stage in 3D and test a QR pass on this device."
            : "Race 1,000 buyers for one seat, preview the stage in 3D and try scanning a ticket twice."}
        </p>
        <div className={s.meta}>
          {offline ? 5 : 6} short stops <i /> No sign-up or payment
        </div>
        <button
          type="button"
          className={s.begin}
          ref={begin}
          onClick={() => {
            rememberChoice("guided");
            start();
          }}
        >
          Take the tour <ArrowRight size={18} />
        </button>
        <button type="button" className={s.browse} onClick={dismiss}>
          Explore on my own
        </button>
      </section>
    </Overlay>
  );
}
export function TourButton({ open }: { open: () => void }) {
  return (
    <button
      type="button"
      className={s.launch}
      aria-label="Demo tour"
      onClick={open}
    >
      <CirclePlay size={17} /> <span>Demo </span>tour
    </button>
  );
}
export function Recap({
  done,
  close,
  restart,
}: {
  done: TourEvent[];
  close: () => void;
  restart: () => void;
}) {
  const highlights = [
    [
      done.includes("race") || done.includes("recording"),
      done.includes("race")
        ? "Ran a database race"
        : "Replayed a recorded race",
    ],
    [done.includes("previewed"), "Previewed a seat in 3D"],
    [done.includes("booked"), "Issued demo tickets"],
    [done.includes("presented"), "Opened a QR entry pass"],
    [
      done.includes("duplicate") || done.includes("admitted"),
      done.includes("duplicate")
        ? "Tested duplicate rejection"
        : "Checked in a guest",
    ],
    [done.includes("edited"), "Changed a venue layout"],
    [done.includes("overview"), "Explored event analytics"],
    [done.includes("published"), "Published a shared show"],
  ] as const;
  const tried = highlights.filter(([yes]) => yes);
  return (
    <Overlay className={s.welcome} title="End of tour" close={close}>
      <section>
        <button
          type="button"
          className={s.dismiss}
          aria-label="Close tour summary"
          onClick={close}
        >
          <X size={18} />
        </button>
        <h2>That’s the tour</h2>
        {tried.length > 0 ? (
          <ul>
            {tried.map(([, label]) => (
              <li key={label}>
                <Check size={16} />
                {label}
              </li>
            ))}
          </ul>
        ) : (
          <p>Open Demo tour anytime to jump back into a feature.</p>
        )}
        <a
          href="https://github.com/Ostailor/encore"
          target="_blank"
          rel="noopener noreferrer"
        >
          Explore the code <ArrowUpRight size={16} />
        </a>
        <button type="button" className={s.begin} onClick={close}>
          Keep exploring <ArrowRight size={17} />
        </button>
        <button type="button" className={s.browse} onClick={restart}>
          Restart tour
        </button>
      </section>
    </Overlay>
  );
}
