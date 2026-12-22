"use client";

import Link from "next/link";
import { type ReactNode, useCallback, useState } from "react";

/** How far one tap of back or forward moves, in seconds. */
const STEP = 5;

/**
 * Plays muted while at least half of it is on screen and stops when it leaves. A ref callback
 * with a cleanup, not an effect: it is tied to the element's life, not to renders.
 */
function useAutoplay(): (video: HTMLVideoElement | null) => (() => void) | undefined {
  return useCallback((video: HTMLVideoElement | null) => {
    if (!video || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const watcher = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          void video.play().catch(() => undefined);
        } else {
          video.pause();
        }
      },
      { threshold: 0.5 },
    );
    watcher.observe(video);
    return () => watcher.disconnect();
  }, []);
}

function Icon({ d }: { readonly d: string }): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const PLAY = "M8 5.5v13l10.5-6.5z";
const PAUSE = "M7 5h3.5v14H7zM13.5 5H17v14h-3.5z";
const BACK = "M11 7 5 12l6 5V7zm7 0-6 5 6 5V7z";
const FORWARD = "M13 7l6 5-6 5V7zM6 7l6 5-6 5V7z";
const SOUND = "M4 9.5h3.5L12 6v12l-4.5-3.5H4zM15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11";
const MUTED = "M4 9.5h3.5L12 6v12l-4.5-3.5H4zM16 9.5l5 5M21 9.5l-5 5";

/** The 55-second story film: a post becomes a coin, the clock runs, holders split the pot. */
export function Story(): ReactNode {
  const autoplay = useAutoplay();
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [progress, setProgress] = useState(0);

  const attach = useCallback(
    (element: HTMLVideoElement | null) => {
      setVideo(element);
      return autoplay(element);
    },
    [autoplay],
  );
  const toggle = (): void => {
    if (!video) {
      return;
    }
    if (video.paused) {
      void video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  };
  const skip = (seconds: number): void => {
    if (video) {
      video.currentTime = Math.min(Math.max(0, video.currentTime + seconds), video.duration || 0);
    }
  };
  const sound = (): void => {
    if (video) {
      video.muted = !video.muted;
      setMuted(video.muted);
      if (!video.muted && video.paused) {
        void video.play().catch(() => undefined);
      }
    }
  };

  return (
    <section
      className="story"
      aria-labelledby="story-title"
    >
      <div className="story-copy">
        <h2
          id="story-title"
          className="story-title"
        >
          From post to pot <em>in under a minute.</em>
        </h2>
        <p className="story-note">Sample data.</p>
        <Link
          href="/launch"
          className="btn btn-light"
        >
          Launch a meemcoin
        </Link>
      </div>
      <div
        className="story-player"
        data-playing={playing}
      >
        {/* biome-ignore lint/a11y/useMediaCaption: the film's words are on screen; it has no speech */}
        <video
          ref={attach}
          className="story-film"
          poster="/assets/film/story-poster.jpg"
          muted
          playsInline
          loop
          preload="metadata"
          width={720}
          height={1280}
          onClick={toggle}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onTimeUpdate={(event) => {
            const { currentTime, duration } = event.currentTarget;
            setProgress(duration ? currentTime / duration : 0);
          }}
        >
          <source
            src="/assets/film/story.webm"
            type="video/webm"
          />
          <source
            src="/assets/film/story.mp4"
            type="video/mp4"
          />
        </video>
        <div
          className="story-progress"
          aria-hidden="true"
        >
          <span style={{ transform: `scaleX(${progress})` }} />
        </div>
        <div className="story-controls">
          <button
            type="button"
            onClick={() => skip(-STEP)}
            aria-label={`Back ${STEP} seconds`}
          >
            <Icon d={BACK} />
          </button>
          <button
            type="button"
            className="story-play"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play"}
          >
            <Icon d={playing ? PAUSE : PLAY} />
          </button>
          <button
            type="button"
            onClick={() => skip(STEP)}
            aria-label={`Forward ${STEP} seconds`}
          >
            <Icon d={FORWARD} />
          </button>
          <button
            type="button"
            onClick={sound}
            aria-label={muted ? "Sound on" : "Sound off"}
            aria-pressed={!muted}
          >
            <Icon d={muted ? MUTED : SOUND} />
          </button>
        </div>
      </div>
    </section>
  );
}
