/**
 * Scroll and pointer motion for the landing page. Each `[data-scene]` gets `--p`, 0 to 1:
 *   data-scene="pin"   how far its sticky stage has been scrolled through
 *   data-scene="pass"  how far it has travelled up the screen
 * CSS does the rest with transforms. Use as a ref: `<div ref={playScenes}>`.
 * With reduced motion nothing runs, and the CSS shows each scene as a finished picture.
 */
const RUN_SECONDS = 4 * 3_600;
const EXAMPLE_POT = 72;
/** When the example clock starts and hits zero, and the parts of the scene that follow. */
const CLOCK = { start: 0.06, zero: 0.7 } as const;
const PHASES = [0.2, 0.69, 0.82] as const;

const clamp = (value: number): number => Math.min(1, Math.max(0, value));
const two = (value: number): string => String(value).padStart(2, "0");

type Scene = {
  readonly element: HTMLElement;
  readonly pinned: boolean;
  readonly countdown: HTMLElement | null;
  readonly pot: HTMLElement | null;
  shown: number;
};

function drawClock(scene: Scene): void {
  const { element, countdown, pot, shown } = scene;
  const run = clamp((shown - CLOCK.start) / (CLOCK.zero - CLOCK.start));
  element.style.setProperty("--run", run.toFixed(4));
  const phase = String(PHASES.filter((at) => shown >= at).length);
  if (element.dataset["phase"] !== phase) {
    element.dataset["phase"] = phase;
  }
  if (countdown) {
    const left = Math.ceil(RUN_SECONDS * (1 - run));
    const text = `${two(Math.floor(left / 3_600))}:${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
    if (countdown.textContent !== text) {
      countdown.textContent = text;
    }
  }
  if (pot) {
    pot.textContent = (EXAMPLE_POT * run).toFixed(0);
  }
}

export function playScenes(root: HTMLElement | null): (() => void) | undefined {
  if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return undefined;
  }
  const scenes = [...root.querySelectorAll<HTMLElement>("[data-scene]")].map(
    (element): Scene => ({
      element,
      pinned: element.dataset["scene"] === "pin",
      countdown: element.querySelector("[data-countdown]"),
      pot: element.querySelector("[data-pot]"),
      shown: -1,
    }),
  );
  const pointer = { x: 0, y: 0, shownX: 0, shownY: 0 };
  let frame = 0;

  const draw = (): void => {
    frame = 0;
    const height = window.innerHeight;
    let moving = false;
    for (const scene of scenes) {
      const box = scene.element.getBoundingClientRect();
      if (scene.shown >= 0 && (box.bottom < -height || box.top > height * 2)) {
        continue;
      }
      const target = scene.pinned
        ? clamp(-box.top / Math.max(1, box.height - height))
        : clamp((height - box.top) / (height + box.height));
      const gap = target - scene.shown;
      // The first frame jumps to its place. After that it glides, which hides coarse wheel steps.
      scene.shown = scene.shown < 0 || Math.abs(gap) < 0.0004 ? target : scene.shown + gap * 0.18;
      moving ||= scene.shown !== target;
      scene.element.style.setProperty("--p", scene.shown.toFixed(4));
      if (scene.countdown) {
        drawClock(scene);
      }
    }
    const [dx, dy] = [pointer.x - pointer.shownX, pointer.y - pointer.shownY];
    if (Math.abs(dx) + Math.abs(dy) > 0.002) {
      pointer.shownX += dx * 0.08;
      pointer.shownY += dy * 0.08;
      root.style.setProperty("--mx", pointer.shownX.toFixed(3));
      root.style.setProperty("--my", pointer.shownY.toFixed(3));
      moving = true;
    }
    if (moving) {
      ask();
    }
  };
  const ask = (): void => {
    frame ||= requestAnimationFrame(draw);
  };
  const point = (event: PointerEvent): void => {
    if (event.pointerType === "mouse") {
      pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
      pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      ask();
    }
  };
  addEventListener("scroll", ask, { passive: true });
  addEventListener("resize", ask);
  addEventListener("pointermove", point, { passive: true });
  ask();
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("scroll", ask);
    removeEventListener("resize", ask);
    removeEventListener("pointermove", point);
  };
}
