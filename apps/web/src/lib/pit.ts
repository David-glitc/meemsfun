/**
 * The toy pit in the footer: circles that fall, collide and can be thrown with a mouse or tapped on
 * a phone. It starts when the pit is on screen and stops once everything lies still.
 * Use as a ref on the pit. Every child with `data-toy` is a body, as wide as CSS makes it.
 */
type Toy = {
  readonly element: HTMLElement;
  radius: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
};

const GRAVITY = 2_600;
const STEPS = 4;
const BOUNCE = 0.32;
/** The drawing fills this much of its square picture. */
const BODY = 0.37;

export function runPit(pit: HTMLElement | null): (() => void) | undefined {
  if (!pit) {
    return undefined;
  }
  let width = pit.clientWidth;
  let height = pit.clientHeight;
  const toys = [...pit.querySelectorAll<HTMLElement>("[data-toy]")].map(
    (element, i, all): Toy => ({
      element,
      radius: element.offsetWidth * BODY,
      x: width * ((((i * 7) % all.length) + 0.5) / all.length),
      y: -120 - i * 150,
      vx: ((i % 3) - 1) * 120,
      vy: 0,
      angle: ((i * 47) % 50) - 25,
      spin: ((i % 5) - 2) * 40,
    }),
  );
  let frame = 0;
  let before = 0;
  let quiet = 0;
  let held: { toy: Toy; x: number; y: number } | null = null;

  const step = (dt: number): void => {
    for (const toy of toys) {
      if (held?.toy === toy) {
        toy.vx = (held.x - toy.x) * 14;
        toy.vy = (held.y - toy.y) * 14;
      } else {
        toy.vy += GRAVITY * dt;
      }
      toy.x += toy.vx * dt;
      toy.y += toy.vy * dt;
      toy.angle += toy.spin * dt;
      if (toy.y > height - toy.radius) {
        toy.y = height - toy.radius;
        toy.vy *= toy.vy > 60 ? -BOUNCE : 0;
        toy.vx *= 0.985;
        // Rolling: the surface speed matches the ground.
        toy.spin += ((toy.vx / toy.radius) * 57.3 - toy.spin) * 0.12;
      }
      if (toy.x < toy.radius || toy.x > width - toy.radius) {
        toy.x = Math.min(width - toy.radius, Math.max(toy.radius, toy.x));
        toy.vx *= -BOUNCE;
      }
    }
    for (const [i, a] of toys.entries()) {
      for (const b of toys.slice(i + 1)) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const far = Math.hypot(dx, dy) || 1;
        const overlap = a.radius + b.radius - far;
        if (overlap <= 0) {
          continue;
        }
        const [nx, ny] = [dx / far, dy / far];
        const share = b.radius ** 2 / (a.radius ** 2 + b.radius ** 2);
        a.x -= nx * overlap * share;
        a.y -= ny * overlap * share;
        b.x += nx * overlap * (1 - share);
        b.y += ny * overlap * (1 - share);
        const closing = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (closing < 0) {
          const push = closing * (closing < -80 ? 1 + BOUNCE : 1);
          a.vx += push * nx * share;
          a.vy += push * ny * share;
          b.vx -= push * nx * (1 - share);
          b.vy -= push * ny * (1 - share);
          const slide = (b.vx - a.vx) * -ny + (b.vy - a.vy) * nx;
          a.spin += (slide / a.radius) * 1.4;
          b.spin += (slide / b.radius) * 1.4;
        }
        a.spin *= 0.985;
        b.spin *= 0.985;
      }
    }
  };
  const place = (): void => {
    for (const { element, x, y, angle } of toys) {
      const half = element.offsetWidth / 2;
      element.style.transform = `translate3d(${(x - half).toFixed(1)}px, ${(y - half).toFixed(1)}px, 0) rotate(${angle.toFixed(1)}deg)`;
    }
  };
  const tick = (now: number): void => {
    const dt = Math.min(0.032, (now - (before || now)) / 1_000) / STEPS;
    before = now;
    for (let i = 0; i < STEPS; i++) {
      step(dt);
    }
    place();
    const busiest = Math.max(...toys.map(({ vx, vy }) => Math.abs(vx) + Math.abs(vy)));
    quiet = busiest < 24 && !held ? quiet + 1 : 0;
    frame = quiet < 45 ? requestAnimationFrame(tick) : 0;
  };
  const wake = (): void => {
    quiet = 0;
    if (!frame) {
      before = 0;
      frame = requestAnimationFrame(tick);
    }
  };
  const stop = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  pit.dataset["ready"] = "true";
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (let i = 0; i < 2_400; i++) {
      step(1 / 240);
    }
    place();
    return undefined;
  }
  place();

  const spot = (event: PointerEvent): { x: number; y: number } => {
    const box = pit.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const press = (event: PointerEvent): void => {
    const at = spot(event);
    const toy = toys.findLast(({ x, y, radius }) => Math.hypot(at.x - x, at.y - y) < radius * 1.15);
    if (!toy) {
      return;
    }
    if (event.pointerType === "mouse") {
      event.preventDefault();
      held = { toy, ...at };
      pit.dataset["holding"] = "true";
    } else {
      // A finger on the pit usually wants to scroll, so a touch is a kick and not a grab.
      toy.vy = -1_150;
      toy.vx += (toy.x - at.x) * 9;
      toy.spin += (toy.x - at.x) * 6;
    }
    wake();
  };
  const move = (event: PointerEvent): void => {
    if (held) {
      Object.assign(held, spot(event));
    }
  };
  const release = (): void => {
    held = null;
    delete pit.dataset["holding"];
  };
  const resize = new ResizeObserver(() => {
    width = pit.clientWidth;
    height = pit.clientHeight;
    for (const toy of toys) {
      toy.radius = toy.element.offsetWidth * BODY;
    }
    if (frame || quiet > 0) {
      wake();
    }
  });
  const seen = new IntersectionObserver(([entry]) => (entry?.isIntersecting ? wake() : stop()), {
    threshold: 0.2,
  });
  resize.observe(pit);
  seen.observe(pit);
  pit.addEventListener("pointerdown", press);
  addEventListener("pointermove", move);
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  return () => {
    stop();
    resize.disconnect();
    seen.disconnect();
    pit.removeEventListener("pointerdown", press);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", release);
    removeEventListener("pointercancel", release);
  };
}
