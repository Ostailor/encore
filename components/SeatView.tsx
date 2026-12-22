"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ChevronDown, Maximize, X } from "lucide-react";
import type { Show, Seat } from "@/lib/types";
import s from "./Booking.module.css";

const seatName = (seat: Seat) =>
  `${seat.section} · Row ${seat.row} · Seat ${seat.number}`;
// Project the auditorium from seat coordinates. The builder describes a plan,
// so height, seat spacing and stage dimensions are illustrative rather than surveyed.
function drawArena(
  ctx: CanvasRenderingContext2D,
  photo: HTMLImageElement,
  seats: Seat[],
  seat: Seat,
  look: number,
) {
  const W = ctx.canvas.width,
    H = ctx.canvas.height;
  type Pt = { x: number; y: number; z: number };
  const row = (s: Seat) => (s.y - 94) / 23;
  const world = (s: Seat) => ({
    x: ((s.x - 380) * 0.81) / 23,
    z: 9 + row(s) * 1.12,
    y: 0.15 * row(s) + Math.max(0, row(s) - 8) * 0.33,
  });
  const camera = world(seat);
  const elevation = camera.y + 1.33,
    yaw = Math.atan2(-camera.x, camera.z) + look;
  const co = Math.cos(yaw),
    sn = Math.sin(yaw),
    focal = Math.min(W * 0.59, H * 1.25);
  const horizon =
    H * 0.49 + ((3.8 - elevation) * focal) / Math.hypot(camera.x, camera.z);
  function project(x: number, y: number, z = 0): Pt {
    const dx = x - camera.x,
      dz = camera.z - z,
      depth = dz * co + dx * sn;
    return {
      x: W * 0.5 + (focal * (dx * co - dz * sn)) / depth,
      y: horizon + (focal * (elevation - y)) / depth,
      z: depth,
    };
  }
  function panel(points: Pt[], paint: string | CanvasGradient) {
    if (points.some((p) => p.z <= 0.5)) return;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.fillStyle = paint;
    ctx.fill();
  }
  function wall(
    x: number,
    y: number,
    w: number,
    h: number,
    paint: string | CanvasGradient,
    z = 0,
  ) {
    panel(
      [
        project(x, y, z),
        project(x + w, y, z),
        project(x + w, y + h, z),
        project(x, y + h, z),
      ],
      paint,
    );
  }
  function glow(p: Pt, r: number, color: string) {
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, color.slice(0, 7) + "00");
    ctx.fillStyle = g;
    ctx.fillRect(p.x - r, p.y - r, 2 * r, 2 * r);
  }
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#08070d");
  bg.addColorStop(0.5, "#321827");
  bg.addColorStop(0.8, "#12111c");
  bg.addColorStop(1, "#050609");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Floor and stage apron extend past both wings.
  const ground = ctx.createLinearGradient(0, H * 0.45, 0, H);
  ground.addColorStop(0, "#2c151a");
  ground.addColorStop(0.55, "#151118");
  ground.addColorStop(1, "#040407");
  ctx.fillStyle = ground;
  ctx.fillRect(0, H * 0.52, W, H * 0.48);
  glow(project(0, 3), H * 1.1, "#ff431c55");
  // Horizontal trusses built into the dark ceiling.
  for (let n = 0; n < 6; n++) {
    const rigH = 9 + n * 1.3;
    wall(-22, rigH, 44, 0.3, "#0f0d14", -5);
    for (let i = -20; i <= 20; i += 2) {
      const p = project(i, rigH, -5);
      if (p.z <= 1) continue;
      glow(p, (0.46 * focal) / p.z, "#ff752844");
      glow(p, (0.09 * focal) / p.z, "#ffb765dd");
    }
  }
  for (let i = -16; i < 16; i++) {
    wall(i, -0.3, 1.05, 1.4, "#0d0a12");
    wall(i, 0.95, 1, 0.045, "#943924");
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = side * 16;
      const z = i * 3;
      wall(x - 0.11, -0.1, 0.22, 16, "#100b12", z);
      const bulb = project(x, 8, z);
      if (bulb.z < 0.8) continue;
      glow(bulb, (1.5 * focal) / bulb.z, "#ff682944");
      glow(bulb, (0.2 * focal) / bulb.z, "#ffab6dcf");
    }
  }

  // Side gantries and LED strips.
  const red = "#ff5226";
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const x = (8 + i * 1.12) * side;
      wall(x - 0.38, 0.94, 0.76, 7 - i * 0.51, "#110e13");
      wall(x - 0.035, 1, 0.07, 6.9 - i * 0.51, i % 2 ? red : "#ff9577");
      glow(project(x, 3), focal * 0.058, "#ff5d2940");
    }
  }
  wall(-7.35, 0.8, 14.7, 7, "#0b090d");
  // Render narrow vertical slices at their own depth so the LED wall keeps
  // its perspective as the viewer moves between sides of the room.
  if (photo.naturalWidth) {
    const sourceW = Math.min(photo.naturalWidth, photo.naturalHeight * 2.2);
    const sourceH = sourceW / 2.2;
    const x0 = (photo.naturalWidth - sourceW) * 0.72,
      y0 = (photo.naturalHeight - sourceH) * 0.12;
    const slices = 300;
    for (let i = 0; i < slices; i++) {
      const x = -7 + (14 * i) / slices;
      const a = project(x, 7.5),
        b = project(x + 14 / slices, 1.15);
      ctx.drawImage(
        photo,
        x0 + (i * sourceW) / slices,
        y0,
        sourceW / slices,
        sourceH,
        a.x,
        a.y,
        b.x - a.x + 1,
        b.y - a.y,
      );
    }
  }
  wall(-10, 7.97, 20, 0.28, "#131016");
  panel(
    [
      project(-10, 1),
      project(10, 1),
      project(10, 1, 1.3),
      project(-10, 1, 1.3),
    ],
    "#51262a",
  );
  wall(-10, 0, 20, 1, "#120e13", 1.3);
  wall(-10, 0.92, 20, 0.07, "#ff8c4c", 1.3);
  for (let i = -9; i <= 9; i++) {
    const p = project(i, 7.93),
      radius = focal / p.z;
    const cone = ctx.createLinearGradient(p.x, p.y, p.x, p.y + radius * 6);
    const warm = i % 3 !== 0;
    cone.addColorStop(0, warm ? "#ff7a3566" : "#ffd9bb77");
    cone.addColorStop(1, "#ff653300");
    const target = i + (i % 2 ? -3.6 : 3.6);
    panel([p, project(target - 1.3, 1, 1), project(target + 1.3, 1, 1)], cone);
    glow(p, radius * 0.87, warm ? "#ff581db5" : "#ffb670cc");
    glow(p, radius * 0.23, "#ffdfacf0");
    glow(p, radius * 0.11, "#ffffff");
    glow(project(i, 1, 1.3), radius * 0.4, "#ff4c1e95");
  }
  // Gently light the walkway from the LED strips.
  const spill = ctx.createLinearGradient(0, H * 0.56, 0, H * 0.97);
  spill.addColorStop(0, "#ff6c3116");
  spill.addColorStop(1, "#ff7c3100");
  for (let n = -10; n <= 10; n++) {
    panel(
      [
        project(n, 0.01, 1.4),
        project(n + 0.25, 0.01, 1.4),
        project(n + 1, 0.01, 8),
        project(n - 0.75, 0.01, 8),
      ],
      spill,
    );
  }
  // Back-to-front painter's algorithm. Near clipping omits the viewer's own seat.
  const chairs = seats
    .map((s) => {
      const { x, y, z } = world(s);
      return project(x, y + 1.02, z);
    })
    .filter((p) => p.z > 0.54);
  chairs.sort((a, b) => b.z - a.z);
  for (const p of chairs) {
    const w = (0.67 * focal) / p.z;
    if (p.x < -w || p.x > W + w || p.y > H + w) continue;

    ctx.fillStyle = "#03030877";
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + w * 1.65, w * 0.75, w * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#08080dbf";
    ctx.fillRect(p.x - w * 0.36, p.y + w * 0.8, w * 0.72, w * 0.8);
    ctx.fillStyle = "#190f16";
    ctx.fillRect(p.x - w * 0.12, p.y + w * 1.4, w * 0.24, w * 0.3);
    const fill = ctx.createLinearGradient(p.x, p.y, p.x, p.y + w);
    fill.addColorStop(0, "#9c4739");
    fill.addColorStop(0.055, "#48242a");
    fill.addColorStop(0.23, "#271622");
    fill.addColorStop(1, "#0a090f");
    ctx.beginPath();
    ctx.roundRect(p.x - w * 0.5, p.y, w, w * 1.25, w * 0.18);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#1a0c16";
    ctx.lineWidth = w * 0.025;
    ctx.stroke();
    ctx.fillStyle = "#daad8955";
    ctx.fillRect(p.x - w * 0.105, p.y + w * 0.18, w * 0.21, w * 0.055);
  }
  const edge = ctx.createRadialGradient(
    W / 2,
    H / 2,
    H * 0.2,
    W / 2,
    H * 0.5,
    W * 0.64,
  );
  edge.addColorStop(0, "#09061100");
  edge.addColorStop(1, "#040309cb");
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, W, H);
}

export default function SeatView({
  guided,
  seats,
  chosen,
  show,
  close,
}: {
  guided?: boolean;
  seats: Seat[];
  chosen: Seat[];
  show: Show;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [id, setId] = useState(chosen[0].id);
  const seat = chosen.find((candidate) => candidate.id === id) ?? chosen[0];
  const [look, setLook] = useState(0);
  const drag = useRef({ x: 0, look: 0 });
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const [photo, setPhoto] = useState<HTMLImageElement>();
  useEffect(() => {
    const image = new Image();
    image.onload = () => setPhoto(image);
    image.src = show.image;
    return () => {
      image.onload = null;
    };
  }, [show.image]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !photo) return;
    const frame = requestAnimationFrame(() =>
      drawArena(ctx, photo, seats, seat, look),
    );
    return () => cancelAnimationFrame(frame);
  }, [seats, seat, look, photo]);
  return (
    <dialog
      ref={ref}
      className={s.view}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label="Seat preview"
    >
      <header>
        <h2>{guided ? "Seat view" : "View from your seat"}</h2>
        {guided ? (
          <button className={s.backToSeats} onClick={close}>
            <ArrowLeft size={16} /> Back to seats
          </button>
        ) : (
          <button
            className={s.round}
            aria-label="Close preview"
            onClick={close}
          >
            <X size={18} />
          </button>
        )}
      </header>
      <canvas
        ref={canvas}
        width="1600"
        height="900"
        aria-label={seatName(seat)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, look };
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            setLook(
              Math.min(
                0.45,
                Math.max(
                  -0.45,
                  drag.current.look +
                    (drag.current.x - e.clientX) / e.currentTarget.clientWidth,
                ),
              ),
            );
        }}
      />
      <div className={s.viewActions}>
        <label className={s.dropdown}>
          <select
            aria-label="Preview selected seat"
            value={seat.id}
            onChange={(e) => {
              setLook(0);
              setId(e.currentTarget.value);
            }}
          >
            {chosen.map((s) => (
              <option key={s.id} value={s.id}>
                {seatName(s)}
              </option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
        <button
          className={s.round}
          aria-label="Look left"
          onClick={() => setLook(Math.max(-0.45, look - 0.15))}
        >
          <ArrowLeft size={17} />
        </button>
        <button
          className={s.round}
          aria-label="Center view"
          onClick={() => setLook(0)}
        >
          <Maximize size={16} />
        </button>
        <button
          className={s.round}
          aria-label="Look right"
          onClick={() => setLook(Math.min(0.45, look + 0.15))}
        >
          <ArrowRight size={17} />
        </button>
      </div>
      <p>
        {guided
          ? "Drag to look around this simulated view, then choose Back to seats."
          : "Drag to look around. This is a simulated view based on the seating plan. Actual sightlines may vary."}
      </p>
    </dialog>
  );
}
