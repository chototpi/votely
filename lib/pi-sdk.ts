import { PI_NETWORK_CONFIG } from "@/lib/system-config";

let sdkInitPromise: Promise<void> | null = null;
let adsScriptPromise: Promise<void> | null = null;

/**
 * The core Pi SDK script is loaded statically by PiSdkLoader using Next Script
 * (beforeInteractive), following the Pi Core Team demo's index.html pattern.
 * This function only initializes the already-loaded SDK and is safe to call
 * from authentication and payment flows.
 */
export function initializePiSDK(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Pi SDK can only be initialized in a browser."));
  }

  if (!window.Pi) {
    return Promise.reject(
      new Error("The Pi SDK has not loaded yet. Please refresh Pi Browser and try again."),
    );
  }

  if (!sdkInitPromise) {
    // Match the official Pi Core Team demo: Pi.init({ version: "2.0" }).
    // Mainnet is the default; do not pass SDKLite or a Testnet setting here.
    sdkInitPromise = window.Pi.init({ version: "2.0" }).catch((error) => {
      sdkInitPromise = null;
      throw error;
    });
  }

  return sdkInitPromise;
}

function loadAdsScriptOnce(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Pi Ads can only be initialized in a browser."));
  }
  if (window.Pi?.Ads) return Promise.resolve();
  if (adsScriptPromise) return adsScriptPromise;

  adsScriptPromise = new Promise<void>((resolve, reject) => {
    const src = "https://sdk.minepi.com/pi-ads.js";
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    const script = existing ?? document.createElement("script");
    let settled = false;
    const timeoutId = window.setTimeout(() => finish(new Error("Pi Ads script loading timed out.")), 15000);
    const cleanup = () => {
      window.clearTimeout(timeoutId);
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (error) reject(error);
      else if (window.Pi?.Ads) resolve();
      else reject(new Error("Pi Ads API is unavailable."));
    };
    const onLoad = () => finish();
    const onError = () => finish(new Error("Unable to load Pi Ads."));

    if (window.Pi?.Ads) {
      finish();
      return;
    }
    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (!existing) {
      script.src = src;
      script.async = true;
      document.head.appendChild(script);
    }
  }).catch((error) => {
    adsScriptPromise = null;
    throw error;
  });

  return adsScriptPromise;
}

/** Load the separate Pi Ads script only when rewarded ads are requested. */
export async function initializePiAds(): Promise<void> {
  await initializePiSDK();
  await loadAdsScriptOnce();
}
