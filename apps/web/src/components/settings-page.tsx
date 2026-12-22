"use client";

import { useMutation } from "@tanstack/react-query";
import Link from "next/link";
import { type ReactNode, useSyncExternalStore } from "react";
import { InstallButton } from "@/components/install";
import { MoreLinks } from "@/components/more-links";
import { TradeSettings } from "@/components/trade-settings";
import {
  type AlertKind,
  alertSupport,
  setAlertKind,
  turnAlertsOff,
  turnAlertsOn,
  useAlerts,
} from "@/lib/alerts";
import { setTheme, useTheme } from "@/lib/theme";
import { useWallet } from "@/lib/wallet";

const KINDS: readonly { readonly id: AlertKind; readonly title: string; readonly line: string }[] =
  [
    { id: "endings", title: "Nearly zero", line: "Five minutes before a coin you hold closes." },
    { id: "results", title: "You survived", line: "What you won when a run ends." },
    { id: "mine", title: "Your meemcoins", line: "When somebody buys one you launched." },
    { id: "follows", title: "People you follow", line: "When one of them launches." },
    {
      id: "drafts",
      title: "Agent drafts",
      line: "When your agent prepares a launch for you to sign.",
    },
  ];

function Switch({
  title,
  line,
  on,
  disabled,
  onChange,
}: {
  readonly title: string;
  readonly line: string;
  readonly on: boolean;
  readonly disabled: boolean;
  readonly onChange: (on: boolean) => void;
}): ReactNode {
  return (
    <label className="switch-row">
      <span>
        <strong>{title}</strong>
        <span className="quiet">{line}</span>
      </span>
      <input
        type="checkbox"
        role="switch"
        aria-checked={on}
        checked={on}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

const never = () => () => {};

function Alerts(): ReactNode {
  const alerts = useAlerts();
  const { session } = useWallet();
  // The page is built without a browser, so the answer waits until there is one.
  const support = useSyncExternalStore(never, alertSupport, () => null);
  const save = useMutation({ mutationFn: (work: () => Promise<void>) => work() });
  if (support === null) {
    return null;
  }
  if (support !== "yes") {
    return (
      <>
        <p>
          {support === "install"
            ? "iPhones only allow alerts from apps on the home screen. Add MEEMS there, then come back here."
            : "This browser can't receive alerts."}
        </p>
        <InstallButton className="btn btn-primary" />
      </>
    );
  }
  return (
    <>
      <Switch
        title="Alerts on this device"
        line="They arrive even when MEEMS is closed."
        on={alerts.on}
        disabled={save.isPending}
        onChange={(on) =>
          save.mutate(() => (on ? turnAlertsOn(session?.address ?? null) : turnAlertsOff()))
        }
      />
      {alerts.on &&
        KINDS.map(({ id, title, line }) => (
          <Switch
            key={id}
            title={title}
            line={line}
            on={alerts.kinds[id]}
            disabled={save.isPending}
            onChange={(on) => save.mutate(() => setAlertKind(id, on))}
          />
        ))}
      <p
        className="quiet"
        role="status"
      >
        {save.isError
          ? save.error.message
          : alerts.on && !session
            ? "Sign in to hear about your own coins. Until then you'll hear about the ones you picked."
            : null}
      </p>
    </>
  );
}

export function SettingsPage(): ReactNode {
  const theme = useTheme();
  return (
    <div className="settings">
      <h1>Preferences</h1>
      <section aria-labelledby="look-title">
        <h2 id="look-title">Look</h2>
        <Switch
          title="Light mode"
          line="For trading in the sun."
          on={theme === "light"}
          disabled={false}
          onChange={(on) => setTheme(on ? "light" : "dark")}
        />
      </section>
      <section aria-labelledby="alerts-title">
        <h2 id="alerts-title">Alerts</h2>
        <Alerts />
      </section>
      <section aria-labelledby="trading-title">
        <h2 id="trading-title">Trading</h2>
        <TradeSettings />
      </section>
      <MoreLinks />
      <p className="quiet">
        Saved on this device. Your name and picture are on{" "}
        <Link
          href="/u"
          className="inline-link"
        >
          your page
        </Link>
        .
      </p>
    </div>
  );
}
