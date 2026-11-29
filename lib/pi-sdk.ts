import { PI_NETWORK_CONFIG } from "@/lib/system-config";

let sdkLoadPromise: Promise<void> | null = null;
let sdkInitPromise: Promise<void> | null = null;

function loadPiSDK(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Pi SDK can only be initialized in a browser."));
  }

  if (window.Pi) return Promise.resolve();

  if (!sdkLoadPromise) {
    sdkLoadPromise = new Promise<void>((resolve, reject) => {
      const src = PI_NETWORK_CONFIG.SDK_URL;
      let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);

      const onLoad = () => {
        cleanup();
        if (window.Pi) resolve();
        else reject(new Error("The Pi SDK script loaded, but the Pi API is unavailable."));
      };
      const onError = () => {
        cleanup();
        sdkLoadPromise = null;
        reject(new Error("Unable to load the Pi SDK. Please refresh and try again."));
      };
      const cleanup = () => {
        script?.removeEventListener("load", onLoad);
        script?.removeEventListener("error", onError);
      };

      const shouldAppend = !script;
      if (!script) {
        script = document.createElement("script");
        script.src = src;
        script.async = true;
      }

      script.addEventListener("load", onLoad, { once: true });
      script.addEventListener("error", onError, { once: true });

      if (window.Pi) {
        cleanup();
        resolve();
      } else if (shouldAppend) {
        document.head.appendChild(script);
      }
    });
  }

  return sdkLoadPromise;
}

/** Load and initialize the Pi SDK exactly once for the current page session. */
export function initializePiSDK(): Promise<void> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("Pi SDK can only be initialized in a browser."));
  }

  if (!sdkInitPromise) {
    sdkInitPromise = loadPiSDK()
      .then(async () => {
        if (!window.Pi) throw new Error("The Pi SDK is unavailable.");
        await window.Pi.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX });
      })
      .catch((error) => {
        // Allow a later retry if initialization failed.
        sdkInitPromise = null;
        throw error;
      });
  }

  return sdkInitPromise;
}
