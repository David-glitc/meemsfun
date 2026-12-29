"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { DockIcon, type DockIconName } from "@/components/dock-icon";
import { InstallBanner, InstallButton } from "@/components/install";
import { MegaFooter } from "@/components/landing/mega-footer";
import { POWERED_BY } from "@/components/logos";
import { FOOTER_LINKS, liveSocials, RESOURCE_LINKS } from "@/components/more-links";
import { MoreMenu } from "@/components/more-menu";
import { Onboarding } from "@/components/onboarding";
import { ConnectWalletButton } from "@/components/privy-wallet";
import { WaitNotice } from "@/components/states";
import { ThemeButton } from "@/components/theme-button";
import { followWallet } from "@/lib/alerts";
import { startApp } from "@/lib/install";
import { trackView } from "@/lib/track";
import { useWallet } from "@/lib/wallet";

type NavLink = {
  readonly href: string;
  readonly label: string;
  readonly glyph?: DockIconName;
};

type AppLink = { readonly href: string; readonly label: string; readonly glyph: DockIconName };

const WALL: AppLink = { href: "/markets", label: "Wall", glyph: "wall" };
const BOARD: AppLink = { href: "/board", label: "Board", glyph: "board" };
const LAUNCH: AppLink = { href: "/launch", label: "Launch", glyph: "launch" };
const GRAVES: AppLink = { href: "/graveyard", label: "Graves", glyph: "graveyard" };
const EARN: AppLink = { href: "/earn", label: "Earn", glyph: "earn" };
const YOU: AppLink = { href: "/u", label: "You", glyph: "you" };

const APP_LINKS: readonly NavLink[] = [WALL, BOARD, GRAVES, EARN, YOU, LAUNCH];
const DOCK_LINKS: readonly AppLink[] = [WALL, GRAVES, LAUNCH, EARN, YOU];
const LANDING_LINKS: readonly NavLink[] = [
  { href: "/markets", label: "Wall", glyph: "wall" },
  { href: "/board", label: "Board", glyph: "board" },
  { href: "/graveyard", label: "Graves", glyph: "graveyard" },
  { href: "/earn", label: "Earn", glyph: "earn" },
  { href: "/meem", label: "$MEEMS" },
];

/** Stacked MEEMS icon mark: chunky cream M over two tilted Electric Green eye-petals. */
function BrandMark(): ReactNode {
  return (
    <span
      className="brand-icon-badge"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 64 64"
        width={30}
        height={30}
        fill="none"
        aria-hidden="true"
      >
        <g transform="translate(32 33) scale(0.54)">
          <path
            d="M18.3 -37.9C19.5 -38.2 20.7 -38.2 21.9 -38.2C23.1 -38.1 24.4 -38.0 25.5 -37.7C26.7 -37.4 27.8 -36.9 28.9 -36.4C30.0 -35.9 31.1 -35.3 32.0 -34.6C33.0 -33.9 34.0 -33.1 34.8 -32.2C35.7 -31.4 36.5 -30.5 37.3 -29.5C38.0 -28.6 38.7 -27.6 39.4 -26.6C40.1 -25.6 40.7 -24.6 41.3 -23.5C41.9 -22.5 42.5 -21.4 43.1 -20.4C43.7 -19.3 44.2 -18.2 44.8 -17.1C45.3 -16.1 45.8 -15.0 46.3 -13.9C46.8 -12.8 47.3 -11.6 47.8 -10.5C48.2 -9.4 48.7 -8.3 49.0 -7.1C49.4 -6.0 49.7 -4.8 49.8 -3.6C49.9 -2.4 50.0 -1.0 49.5 -0.0C48.9 0.9 47.8 1.9 46.7 2.1C45.7 2.3 44.4 1.6 43.3 1.2C42.2 0.8 41.2 0.0 40.1 -0.5C38.9 -0.9 37.8 -1.4 36.7 -1.7C35.5 -2.1 34.3 -2.4 33.1 -2.6C31.9 -2.8 30.7 -2.9 29.5 -3.1C28.4 -3.3 27.0 -3.4 26.0 -4.0C25.1 -4.6 24.5 -5.8 23.7 -6.7C22.9 -7.6 22.3 -9.0 21.3 -9.4C20.3 -9.8 18.9 -9.6 17.9 -9.2C16.9 -8.7 16.1 -7.6 15.3 -6.7C14.4 -5.8 13.7 -4.8 12.9 -3.9C12.2 -2.9 11.5 -1.9 10.6 -1.1C9.7 -0.3 8.8 0.5 7.7 1.1C6.7 1.7 5.5 2.1 4.4 2.4C3.2 2.7 2.0 2.9 0.8 2.9C-0.4 2.9 -1.7 2.9 -2.8 2.6C-4.0 2.4 -5.2 2.0 -6.3 1.5C-7.3 0.9 -8.3 0.2 -9.2 -0.6C-10.1 -1.4 -10.8 -2.4 -11.6 -3.3C-12.3 -4.3 -12.9 -5.4 -13.6 -6.3C-14.4 -7.3 -15.0 -8.7 -16.0 -9.1C-16.9 -9.6 -18.4 -9.5 -19.3 -9.0C-20.2 -8.5 -20.8 -7.1 -21.5 -6.1C-22.3 -5.2 -22.8 -4.0 -23.8 -3.4C-24.8 -2.8 -26.2 -2.9 -27.3 -2.7C-28.5 -2.6 -29.8 -2.6 -31.0 -2.5C-32.2 -2.3 -33.4 -2.1 -34.5 -1.7C-35.7 -1.4 -36.8 -1.0 -38.0 -0.6C-39.1 -0.1 -40.1 0.5 -41.2 1.0C-42.3 1.5 -43.5 2.3 -44.6 2.2C-45.7 2.2 -47.1 1.5 -47.7 0.6C-48.3 -0.2 -48.3 -1.7 -48.3 -2.9C-48.3 -4.0 -47.8 -5.2 -47.5 -6.4C-47.1 -7.5 -46.6 -8.7 -46.1 -9.8C-45.6 -10.9 -45.1 -11.9 -44.5 -13.0C-44.0 -14.1 -43.4 -15.2 -42.8 -16.2C-42.2 -17.3 -41.6 -18.3 -41.0 -19.4C-40.4 -20.4 -39.7 -21.4 -39.0 -22.4C-38.4 -23.4 -37.7 -24.4 -36.9 -25.4C-36.2 -26.3 -35.4 -27.3 -34.6 -28.2C-33.8 -29.1 -32.9 -29.9 -32.0 -30.7C-31.1 -31.5 -30.1 -32.3 -29.1 -32.9C-28.2 -33.6 -27.1 -34.3 -26.0 -34.8C-25.0 -35.4 -23.8 -35.9 -22.7 -36.2C-21.6 -36.6 -20.4 -36.9 -19.2 -37.1C-18.0 -37.2 -16.7 -37.3 -15.6 -37.2C-14.4 -37.1 -13.1 -36.8 -12.0 -36.4C-10.9 -35.9 -9.9 -35.2 -9.0 -34.5C-8.0 -33.7 -7.2 -32.8 -6.4 -31.9C-5.6 -31.0 -4.9 -30.0 -4.2 -29.0C-3.4 -28.1 -2.8 -26.9 -1.8 -26.3C-0.9 -25.6 0.4 -24.9 1.4 -25.0C2.5 -25.0 3.7 -25.9 4.6 -26.6C5.5 -27.3 6.3 -28.4 7.1 -29.3C7.9 -30.2 8.7 -31.1 9.5 -32.0C10.3 -32.9 11.1 -33.8 12.0 -34.6C12.9 -35.4 13.9 -36.2 14.9 -36.7C16.0 -37.3 17.2 -37.7 18.3 -37.9Z"
            fill="#F4F4F0"
          />
          <path
            d="M-28.5 2.9C-27.2 2.8 -25.9 2.9 -24.7 3.0C-23.5 3.1 -22.2 3.4 -21.0 3.7C-19.8 4.0 -18.6 4.4 -17.4 4.9C-16.3 5.4 -15.1 5.9 -14.0 6.6C-13.0 7.2 -11.9 7.9 -10.9 8.7C-9.9 9.5 -9.0 10.3 -8.1 11.2C-7.2 12.1 -6.4 13.0 -5.6 14.1C-4.9 15.1 -4.2 16.2 -3.8 17.3C-3.4 18.5 -2.8 20.2 -3.2 21.0C-3.5 21.9 -5.0 22.6 -6.0 22.5C-7.0 22.4 -8.1 21.1 -9.1 20.4C-10.1 19.7 -11.1 18.9 -12.2 18.2C-13.2 17.6 -14.3 16.9 -15.5 16.4C-16.6 15.9 -17.8 15.4 -19.0 15.0C-20.2 14.6 -21.4 14.3 -22.6 14.1C-23.9 13.8 -25.1 13.7 -26.4 13.6C-27.6 13.6 -28.9 13.6 -30.2 13.7C-31.4 13.9 -32.7 14.0 -33.9 14.4C-35.0 14.8 -36.9 15.3 -37.2 16.1C-37.6 16.8 -36.8 18.2 -36.0 18.9C-35.2 19.6 -33.7 19.9 -32.5 20.3C-31.3 20.7 -30.1 21.0 -28.9 21.4C-27.6 21.7 -26.4 22.0 -25.2 22.3C-24.0 22.6 -22.8 22.9 -21.5 23.2C-20.3 23.4 -19.1 23.7 -17.8 23.9C-16.6 24.2 -15.4 24.4 -14.1 24.6C-12.9 24.8 -11.6 25.0 -10.4 25.2C-9.2 25.5 -7.8 25.5 -6.7 25.9C-5.5 26.3 -4.0 26.8 -3.6 27.8C-3.1 28.7 -3.5 30.3 -4.1 31.3C-4.6 32.4 -5.8 33.2 -6.8 33.9C-7.8 34.6 -9.0 35.1 -10.2 35.5C-11.4 35.9 -12.6 36.2 -13.9 36.3C-15.1 36.5 -16.4 36.6 -17.6 36.6C-18.9 36.6 -20.2 36.5 -21.4 36.4C-22.7 36.3 -23.9 36.1 -25.1 35.9C-26.4 35.6 -27.6 35.3 -28.8 34.9C-30.0 34.5 -31.2 34.1 -32.3 33.6C-33.5 33.1 -34.6 32.6 -35.7 32.0C-36.9 31.4 -37.9 30.7 -39.0 30.1C-40.1 29.4 -41.1 28.7 -42.1 27.9C-43.1 27.2 -44.1 26.4 -45.0 25.5C-45.9 24.7 -46.9 23.8 -47.7 22.8C-48.4 21.9 -49.2 20.8 -49.6 19.6C-50.0 18.5 -50.1 17.1 -49.9 15.9C-49.7 14.7 -49.1 13.5 -48.4 12.5C-47.7 11.5 -46.7 10.6 -45.7 9.8C-44.8 9.0 -43.7 8.3 -42.6 7.6C-41.6 7.0 -40.5 6.4 -39.3 5.8C-38.2 5.3 -37.0 4.8 -35.8 4.4C-34.7 4.0 -33.4 3.7 -32.2 3.4C-31.0 3.2 -29.7 3.0 -28.5 2.9Z"
            fill="#B6FF00"
          />
          <path
            d="M24.6 2.3C25.9 2.2 27.1 2.1 28.4 2.1C29.6 2.2 30.9 2.3 32.1 2.5C33.3 2.8 34.5 3.1 35.7 3.5C36.9 3.9 38.1 4.3 39.2 4.9C40.3 5.4 41.4 6.1 42.4 6.8C43.4 7.5 44.5 8.2 45.4 9.1C46.3 9.9 47.3 10.7 48.0 11.7C48.8 12.7 49.4 13.9 49.8 15.0C50.1 16.2 50.2 17.6 49.9 18.7C49.7 19.9 49.0 21.1 48.3 22.1C47.6 23.0 46.6 23.9 45.6 24.7C44.7 25.5 43.7 26.3 42.7 27.1C41.7 27.8 40.7 28.5 39.6 29.2C38.6 29.8 37.5 30.5 36.4 31.1C35.3 31.7 34.2 32.3 33.1 32.8C32.0 33.3 30.8 33.8 29.6 34.2C28.5 34.7 27.3 35.1 26.1 35.4C24.9 35.7 23.6 36.0 22.4 36.2C21.2 36.4 19.9 36.5 18.7 36.5C17.4 36.6 16.2 36.6 14.9 36.5C13.7 36.4 12.4 36.2 11.2 35.9C10.0 35.6 8.8 35.2 7.7 34.6C6.6 34.0 5.5 33.4 4.7 32.5C3.9 31.6 2.9 30.3 2.9 29.3C2.8 28.2 3.6 26.8 4.5 26.2C5.3 25.5 6.8 25.4 8.0 25.1C9.2 24.8 10.5 24.6 11.7 24.4C12.9 24.1 14.2 23.9 15.4 23.7C16.6 23.4 17.9 23.2 19.1 23.0C20.3 22.8 21.5 22.6 22.8 22.4C24.0 22.1 25.2 21.9 26.4 21.6C27.7 21.4 28.9 21.1 30.1 20.9C31.3 20.6 32.6 20.5 33.8 20.1C35.0 19.7 36.7 19.4 37.2 18.7C37.7 17.9 37.3 16.3 36.7 15.5C36.0 14.7 34.5 14.3 33.3 14.0C32.1 13.6 30.8 13.5 29.6 13.4C28.4 13.3 27.1 13.2 25.9 13.3C24.6 13.4 23.4 13.6 22.2 13.9C20.9 14.2 19.7 14.5 18.6 15.0C17.4 15.4 16.2 15.9 15.1 16.4C14.0 17.0 12.9 17.6 11.9 18.3C10.8 19.0 9.9 19.8 8.8 20.5C7.8 21.2 6.6 22.4 5.7 22.5C4.7 22.6 3.4 21.7 3.1 20.9C2.9 20.0 3.7 18.4 4.2 17.3C4.7 16.2 5.4 15.2 6.2 14.2C6.9 13.2 7.7 12.2 8.6 11.3C9.5 10.4 10.4 9.5 11.3 8.7C12.3 7.9 13.3 7.1 14.3 6.5C15.3 5.8 16.4 5.1 17.5 4.6C18.6 4.0 19.8 3.6 21.0 3.2C22.2 2.8 23.4 2.5 24.6 2.3Z"
            fill="#B6FF00"
          />
        </g>
      </svg>
    </span>
  );
}

function start(): void {
  startApp();
}

/** Runs once for each wallet that signs in, so its alerts come to this device. */
function rememberWallet(marker: HTMLElement | null): void {
  const wallet = marker?.dataset["wallet"];
  if (wallet) {
    followWallet(wallet);
  }
}

/** Coin pages belong to the wall. */
function isCurrent(href: string, pathname: string): boolean {
  return pathname.startsWith(href) || (href === "/markets" && pathname.startsWith("/coin"));
}

/**
 * The landing page and the app have their own navigation. Inside the app the logo goes to the wall,
 * so nobody is thrown back to the pitch.
 */
export function AppShell({ children }: { readonly children: ReactNode }): ReactNode {
  const pathname = usePathname();
  const isLanding = pathname === "/";
  const { session } = useWallet();
  const links = isLanding ? LANDING_LINKS : APP_LINKS;

  return (
    <>
      <a
        href="#main"
        className="skip-link"
      >
        Skip to content
      </a>

      <header
        ref={start}
        className="site-header floating-nav-wrap"
        data-landing={isLanding}
      >
        <div className="floating-nav-pill">
          <Link
            href={isLanding ? "/" : "/markets"}
            className="brand"
            aria-label={isLanding ? "MEEMS home" : "MEEMS, back to the wall"}
          >
            <BrandMark />
            <Image
              src="/assets/art/logo.svg"
              alt="MEEMS"
              width={116}
              height={17}
              className="brand-wordmark-img"
              priority
            />
          </Link>
          <nav
            className="site-nav"
            aria-label="Primary"
          >
            {links.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isCurrent(item.href, pathname) ? "page" : undefined}
              >
                {item.glyph && (
                  <DockIcon
                    name={item.glyph}
                    size={16}
                  />
                )}
                <span>{item.label}</span>
              </Link>
            ))}
          </nav>
          <div className="site-account">
            {isLanding ? (
              <>
                <ThemeButton />
                <MoreMenu key={pathname} />
                <Link
                  href="/markets"
                  className="btn btn-small btn-primary"
                >
                  Open app
                </Link>
              </>
            ) : (
              <>
                <Link
                  href={BOARD.href}
                  className="board-link"
                  aria-label="Board"
                  aria-current={isCurrent(BOARD.href, pathname) ? "page" : undefined}
                >
                  <DockIcon name="board" />
                </Link>
                <ThemeButton />
                <MoreMenu key={pathname} />
                <ConnectWalletButton />
              </>
            )}
          </div>
        </div>
      </header>

      <main id="main">{children}</main>
      <span
        key={pathname}
        ref={trackView}
        hidden
      />
      {session && (
        <span
          key={session.address}
          data-wallet={session.address}
          ref={rememberWallet}
          hidden
        />
      )}

      {isLanding ? (
        <MegaFooter />
      ) : (
        <footer className="site-footer">
          <div className="site-footer-top">
            <p>Meemcoins with a clock.</p>
            <nav aria-label="More">
              {[...RESOURCE_LINKS, ...FOOTER_LINKS, ...liveSocials()].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                >
                  {item.label}
                </Link>
              ))}
              <InstallButton className="text-link" />
            </nav>
          </div>
          <div className="site-powered">
            <span className="site-powered-label">Powered by</span>
            <ul>
              {POWERED_BY.map(({ name, icon: Icon }) => (
                <li
                  key={name}
                  className="powered-badge"
                >
                  <Icon size={16} />
                  <span>{name}</span>
                </li>
              ))}
            </ul>
          </div>
        </footer>
      )}

      <Onboarding />
      <WaitNotice />
      {!isLanding && <InstallBanner />}

      <nav
        className="dock"
        aria-label="Primary, mobile"
      >
        {DOCK_LINKS.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            data-main={item.href === LAUNCH.href || undefined}
            aria-current={isCurrent(item.href, pathname) ? "page" : undefined}
          >
            <span className="dock-glyph">
              <DockIcon
                name={item.glyph}
                size={item.href === LAUNCH.href ? 28 : 22}
              />
            </span>
            <span className="dock-label">{item.label}</span>
          </Link>
        ))}
      </nav>
    </>
  );
}
