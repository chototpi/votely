import { PI_NETWORK_CONFIG } from "@/lib/system-config";

let sdkInitPromise: Promise<void> | null = null;
let adsScriptPromise: Promise<void> | null = null;

function loadScriptOnce(src: string, label: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);

    // If the API is already present, the script has completed successfully.
    if (label === "Pi SDK" && window.Pi) {
      resolve();
      return;
    }
    if (label === "Pi Ads" && window.Pi?.Ads) {
      resolve();
      return;
    }

    const script = existing ?? document.createElement("script");
    if (existing && existing.readyState === "complete") {
      if ((label === "Pi SDK" && window.Pi) || (label === "Pi Ads" && window.Pi?.Ads)) {
        resolve();
      } else {
        reject(new Error(`${label} script was already loaded but its API is unavailable. Please refresh Pi Browser.`));
      }
      return;
    }
    let settled = false;
    const timeoutId = window.setTimeout(() => {
      finish(new Error(`${label} script loading timed out. Please refresh and try again.`));
    }, 15000);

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
      else resolve();
    };
    const onLoad = () => {
      if (label === "Pi SDK" && !window.Pi) {
        finish(new Error("The Pi SDK script loaded, but the Pi API is unavailable."));
        return;
      }
      finish();
    };
    const onError = () => finish(new Error(`Unable to load the ${label} script. Please check your connection.`));

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });

    if (!existing) {
      script.src = src;
      script.async = true;
      script.dataset.votelySdk = label.toLowerCase().replace(/\s+/g, "-");
      document.head.appendChild(script);
    }
  });
}

async function loadPiSDKAndAds(): Promise<void> {
  if (typeof window === "undefined") {
    throw new Error("Pi SDK can only be initialized in a browser.");
  }

  await loadScriptOnce(PI_NETWORK_CONFIG.SDK_URL, "Pi SDK");
  if (!window.Pi) throw new Error("The Pi SDK is unavailable in this browser.");

  // Pi Ads is a separate official script and must be loaded before using Pi.Ads.
  if (!adsScriptPromise) {
    adsScriptPromise = loadScriptOnce("https://sdk.minepi.com/pi-ads.js", "Pi Ads")
      .catch((error) => {
        adsScriptPromise = null;
        throw error;
      });
  }
  await adsScriptPromise;
}

/** Load both official Pi scripts and initialize the main SDK once per page session. */
export function initializePiSDK(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Pi SDK can only be initialized in a browser."));
  }

  if (!sdkInitPromise) {
    sdkInitPromise = loadPiSDKAndAds()
      .then(async () => {
        if (!window.Pi) throw new Error("The Pi SDK is unavailable.");
        await window.Pi.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX });
        if (!window.Pi.Ads) {
          throw new Error("Pi Ads did not initialize. Please update Pi Browser and try again.");
        }
      })
      .catch((error) => {
        sdkInitPromise = null;
        throw error;
      });
  }

  return sdkInitPromise;
}
