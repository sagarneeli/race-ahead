import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useEffect, useRef } from "react";

/** Whether this is the Android or iOS app rather than the website. */
export const inApp = Capacitor.isNativePlatform();

/** Links to tracks and laps open here, whether the app was running or not. */
export function followLinks() {
  if (inApp) void App.addListener("appUrlOpen", ({ url }) => {
    const { pathname, search } = new URL(url);
    if (/^\/(t|c)\/[^/]+\/?$/.test(pathname)) location.assign(pathname + search);
  });
}

/** Answers Android's back button. `false` means that nothing was left to close. */
export function useBack(back: () => boolean) {
  const latest = useRef(back);
  latest.current = back;
  useEffect(() => {
    if (!inApp) return;
    const heard = App.addListener("backButton", () => {
      const open = [...document.querySelectorAll("dialog[open]")].at(-1);
      // Each dialog already knows what Escape means.
      if (open) open.dispatchEvent(new Event("cancel", { cancelable: true }));
      else if (!latest.current()) void App.minimizeApp();
    });
    return () => void heard.then((h) => h.remove());
  }, []);
}
