import { deviceStore } from "@/lib/device-store";

export type Theme = "dark" | "light";

/** The page head reads this key too, in layout.tsx. */
const store = deviceStore<Theme>("meems-theme", "dark", (stored) =>
  stored === "light" ? "light" : "dark",
);

export const useTheme = store.use;

export function setTheme(theme: Theme): void {
  store.set(theme);
  document.documentElement.dataset["theme"] = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "light" ? "#f6f6f1" : "#060607");
}
