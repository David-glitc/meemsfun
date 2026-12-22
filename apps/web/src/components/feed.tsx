"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Empty } from "@/components/states";
import { type FeedViewMode, Wall } from "@/components/wall";
import { arrangeWall, isWallKind, WALL_FILTERS, WALL_SORTS, type WallFilter } from "@/lib/coins";

export function Feed(): ReactNode {
  const router = useRouter();
  const params = useSearchParams();
  const [view, setView] = useState<FeedViewMode>("CARDS");
  const sort = WALL_SORTS.find((s) => s.id === params.get("sort")?.toUpperCase())?.id ?? "HOT";
  const filters: Readonly<Record<WallFilter, string>> = {
    cap: params.get("cap") ?? "",
    age: params.get("age") ?? "",
    liq: params.get("liq") ?? "",
  };
  const q = (params.get("q") ?? "").slice(0, 64);

  const hrefWith = (changes: Readonly<Record<string, string>>): string => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) {
        next.set(key, value);
      } else {
        next.delete(key);
      }
    }
    const query = next.toString();
    return query ? `/markets?${query}` : "/markets";
  };

  const filtered = Object.values(filters).some((value) => value !== "");

  return (
    <>
      <div className="feed-bar">
        <nav
          className="feed-tabs"
          aria-label="Sort by"
        >
          {WALL_SORTS.map((f) => (
            <Link
              key={f.id}
              href={hrefWith({ sort: f.id === "HOT" ? "" : f.id.toLowerCase() })}
              aria-current={f.id === sort ? "page" : undefined}
              scroll={false}
            >
              {f.label}
            </Link>
          ))}
        </nav>

        <div className="feed-controls">
          <search className="feed-search">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                const value = new FormData(event.currentTarget).get("q");
                router.push(hrefWith({ q: typeof value === "string" ? value.trim() : "" }));
              }}
            >
              <label
                htmlFor="feed-q"
                className="sr-only"
              >
                Search by name, ticker or mint
              </label>
              <input
                key={q}
                id="feed-q"
                name="q"
                type="search"
                placeholder="Name, ticker or mint"
                defaultValue={q}
                autoComplete="off"
              />
            </form>
          </search>

          <fieldset
            className="view-switch"
            aria-label="Feed view mode"
          >
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === "CARDS"}
              onClick={() => setView("CARDS")}
            >
              <svg
                viewBox="0 0 18 18"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <rect
                  x="2"
                  y="2"
                  width="5.5"
                  height="5.5"
                  rx="1.2"
                />
                <rect
                  x="10.5"
                  y="2"
                  width="5.5"
                  height="5.5"
                  rx="1.2"
                />
                <rect
                  x="2"
                  y="10.5"
                  width="5.5"
                  height="5.5"
                  rx="1.2"
                />
                <rect
                  x="10.5"
                  y="10.5"
                  width="5.5"
                  height="5.5"
                  rx="1.2"
                />
              </svg>
              <span>Cards</span>
            </button>
            <button
              type="button"
              className="view-switch-btn"
              aria-pressed={view === "TABLE"}
              onClick={() => setView("TABLE")}
            >
              <svg
                viewBox="0 0 18 18"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M2.5 4.5h13M2.5 9h13M2.5 13.5h13" />
              </svg>
              <span>Table</span>
            </button>
          </fieldset>
        </div>
      </div>

      <div className="feed-filters">
        {(
          [
            ["cap", "Market cap"],
            ["age", "Age"],
            ["liq", "Liquidity"],
          ] as const
        ).map(([key, label]) => (
          <select
            key={key}
            aria-label={label}
            data-on={filters[key] !== ""}
            value={filters[key]}
            onChange={(event) =>
              router.replace(hrefWith({ [key]: event.target.value }), { scroll: false })
            }
          >
            {WALL_FILTERS[key].map((band) => (
              <option
                key={band.id}
                value={band.id}
              >
                {band.label}
              </option>
            ))}
          </select>
        ))}
        {filtered && (
          <Link
            href={hrefWith({ cap: "", age: "", liq: "" })}
            className="text-link"
            scroll={false}
          >
            Clear
          </Link>
        )}
      </div>

      <Wall
        filter={{ feed: isWallKind(sort) ? sort : "HOT", venue: "ALL", q }}
        invite={!q && !filtered && sort === "HOT"}
        view={view}
        limit={100}
        arrange={(coins) => arrangeWall(coins, sort, filters, Date.now() / 1_000)}
        empty={
          <Empty title={q ? `Nothing called ${q}.` : "Nothing matches."}>
            <p>{q ? "Try a ticker, or paste a mint." : "Loosen a filter and look again."}</p>
          </Empty>
        }
      />
    </>
  );
}
