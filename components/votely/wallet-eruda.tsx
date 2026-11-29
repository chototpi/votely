"use client";

import { useEffect } from "react";

type ErudaInstance = {
  init: (options?: Record<string, unknown>) => void;
  destroy: () => void;
};

declare global {
  interface Window {
    eruda?: ErudaInstance;
  }
}

/** Loads Eruda only while the Wallet screen is mounted. */
export function WalletEruda() {
  useEffect(() => {
    let cancelled = false;
    let script: HTMLScriptElement | null = null;

    const startEruda = () => {
      if (cancelled || !window.eruda) return;
      window.eruda.init({ tool: ["console", "network", "elements", "resources", "info"] });
    };

    if (window.eruda) {
      startEruda();
    } else {
      script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/eruda";
      script.async = true;
      script.onload = startEruda;
      script.onerror = () => console.error("[Votely Debug] Unable to load Eruda.");
      document.head.appendChild(script);
    }

    return () => {
      cancelled = true;
      if (window.eruda) {
        try { window.eruda.destroy(); } catch (error) {
          console.warn("[Votely Debug] Eruda cleanup failed:", error);
        }
      }
      // Keep the CDN script cached; it will not create a panel until init() is called.
    };
  }, []);

  return null;
}
