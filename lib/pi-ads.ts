import { PI_NETWORK_CONFIG } from "@/lib/system-config";

export type PiRewardedAdResult = {
  type: "rewarded";
  result:
    | "AD_REWARDED"
    | "AD_CLOSED"
    | "AD_DISPLAY_ERROR"
    | "AD_NETWORK_ERROR"
    | "AD_NOT_AVAILABLE"
    | "ADS_NOT_SUPPORTED"
    | "USER_UNAUTHENTICATED";
  adId?: string;
};

let sdkLoadPromise: Promise<void> | null = null;

function withTimeout<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(`${label} timed out. Please close the dialog and try again.`));
    }, timeoutMs);
    promise.then(
      (value) => { window.clearTimeout(timeoutId); resolve(value); },
      (error) => { window.clearTimeout(timeoutId); reject(error); },
    );
  });
}

async function ensurePiSdk(): Promise<void> {
  if (typeof window === "undefined") throw new Error("Pi Ads are only available in a browser.");

  if (!window.Pi) {
    if (!sdkLoadPromise) {
      sdkLoadPromise = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${PI_NETWORK_CONFIG.SDK_URL}"]`);
        const script = existing ?? document.createElement("script");
        const cleanup = () => {
          script.removeEventListener("load", onLoad);
          script.removeEventListener("error", onError);
        };
        const onLoad = () => { cleanup(); resolve(); };
        const onError = () => { cleanup(); reject(new Error("Unable to load the Pi SDK. Please refresh the page and try again.")); };

        if (window.Pi) { resolve(); return; }
        script.addEventListener("load", onLoad, { once: true });
        script.addEventListener("error", onError, { once: true });
        if (!existing) {
          script.src = PI_NETWORK_CONFIG.SDK_URL;
          script.async = true;
          document.head.appendChild(script);
        }
      }).catch((error) => { sdkLoadPromise = null; throw error; });
    }
    await withTimeout(sdkLoadPromise, "Pi SDK loading", 15000);
  }

  if (!window.Pi) throw new Error("The Pi SDK is unavailable. Please open Votely in an updated Pi Browser.");
  // PiAuthProvider initializes the SDK before sign-in. Avoid calling Pi.init() a second time here.
  if (!window.Pi.Ads) throw new Error("Pi Ads are not available in this Pi Browser version. Please update Pi Browser.");
}

export async function showPiRewardedAd(): Promise<PiRewardedAdResult> {
  await ensurePiSdk();
  // Pi Browser manages ad preloading internally. Use the basic documented flow first.
  const result = await withTimeout(
    window.Pi!.Ads!.showAd("rewarded") as Promise<PiRewardedAdResult>,
    "Pi rewarded ad",
    60000,
  );
  if (!result || result.type !== "rewarded" || typeof result.result !== "string") {
    throw new Error("Pi Ads returned an invalid response. Please try again.");
  }
  return result;
}
