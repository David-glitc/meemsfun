"use client";

import Image from "next/image";
import { type ReactNode, useState } from "react";
import { Sheet } from "@/components/sheet";
import { dismissInstall, install, useInstall, useInstallBanner } from "@/lib/install";
import { track } from "@/lib/track";

function ShareGlyph(): ReactNode {
  return (
    <svg
      viewBox="0 0 24 24"
      width={20}
      height={20}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 15V3.5M8 7l4-3.5L16 7M7 11H5.5v9.5h13V11H17" />
    </svg>
  );
}

function IosSteps({ onClose }: { readonly onClose: () => void }): ReactNode {
  return (
    <Sheet
      title="Put MEEMS on your home screen"
      onClose={onClose}
    >
      <ol className="install-steps">
        <li>
          Tap <ShareGlyph /> <strong>Share</strong> in your browser.
        </li>
        <li>
          Scroll down and choose <strong>Add to Home Screen</strong>.
        </li>
        <li>
          Tap <strong>Add</strong>. MEEMS opens full screen from then on.
        </li>
      </ol>
    </Sheet>
  );
}

/** Opens the browser's own install dialog, or the steps on an iPhone. */
export function InstallButton({
  className,
  label = "Get the app",
}: {
  readonly className: string;
  readonly label?: string;
}): ReactNode {
  const state = useInstall();
  const [steps, setSteps] = useState(false);
  if (state === "hidden") {
    return null;
  }
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => (state === "prompt" ? void install() : setSteps(true))}
      >
        {label}
      </button>
      {steps && <IosSteps onClose={() => setSteps(false)} />}
    </>
  );
}

const seen = () => track("install_shown");

export function InstallBanner(): ReactNode {
  if (useInstallBanner() === "hidden") {
    return null;
  }
  return (
    <aside
      ref={seen}
      className="install-banner"
      aria-label="Install MEEMS"
    >
      <Image
        src="/icons/icon-192.png"
        alt=""
        width={44}
        height={44}
      />
      <p>
        <strong>Keep MEEMS close</strong>
        <span>Full screen, one tap away.</span>
      </p>
      <InstallButton
        className="btn btn-small btn-primary"
        label="Install"
      />
      <button
        type="button"
        className="install-close"
        aria-label="Not now"
        onClick={dismissInstall}
      >
        <svg
          viewBox="0 0 16 16"
          width={14}
          height={14}
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M3 3l10 10M13 3L3 13" />
        </svg>
      </button>
    </aside>
  );
}
