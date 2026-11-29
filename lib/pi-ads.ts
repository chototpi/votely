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
let sdkInitPromise: Promise<void> | null = null;

async function ensurePiSdk(): Promise<void> {
  if (typeof window === "undefined") throw new Error("Pi Ads are only available in a browser.");

  if (!window.Pi) {
    if (!sdkLoadPromise) {
      sdkLoadPromise = new Promise<void>((resolve, reject) => {
        const existing = document.querySelector<HTMLScriptElement>(`script[src="${PI_NETWORK_CONFIG.SDK_URL}"]`);
        const script = existing ?? document.createElement("script");
        script.src = PI_NETWORK_CONFIG.SDK_URL;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Unable to load the Pi SDK. Please try again."));
        if (!existing) document.head.appendChild(script);
      }).catch((error) => {
        sdkLoadPromise = null;
        throw error;
      });
    }
    await sdkLoadPromise;
  }

  if (!window.Pi) throw new Error("The Pi SDK is unavailable. Please open Votely in Pi Browser.");
  if (!sdkInitPromise) {
    sdkInitPromise = window.Pi.init({ version: "2.0", sandbox: PI_NETWORK_CONFIG.SANDBOX }).catch((error) => {
      sdkInitPromise = null;
      throw error;
    });
  }
  await sdkInitPromise;
}

export async function showPiRewardedAd(): Promise<PiRewardedAdResult> {
  await ensurePiSdk();
  if (!window.Pi?.Ads) {
    throw new Error("Pi Ads are not supported by this Pi Browser version. Please update Pi Browser.");
  }

  const readiness = await window.Pi.Ads.isAdReady("rewarded");
  if (!readiness.ready) {
    const request = await window.Pi.Ads.requestAd("rewarded");
    if (request.result === "ADS_NOT_SUPPORTED") {
      throw new Error("Pi Ads are not supported by this Pi Browser version. Please update Pi Browser.");
    }
    if (request.result !== "AD_LOADED") {
      throw new Error("No rewarded ad is available right now. Please try again later.");
    }
  }

  return window.Pi.Ads.showAd("rewarded");
}
