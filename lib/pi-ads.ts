import { initializePiAds } from "@/lib/pi-sdk";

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

function withTimeout<T>(promise: Promise<T>, label: string, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(`${label} timed out. Please try again.`));
    }, timeoutMs);
    promise.then(
      (value) => { window.clearTimeout(timeoutId); resolve(value); },
      (error) => { window.clearTimeout(timeoutId); reject(error); },
    );
  });
}

export async function showPiRewardedAd(): Promise<PiRewardedAdResult> {
  // Important: a restored local session does not run Pi.authenticate(), so the
  // SDK must still be initialized here before calling any Pi SDK method.
  await withTimeout(initializePiAds(), "Pi Ads initialization", 15000);

  if (!window.Pi?.Ads) {
    throw new Error("Pi Ads are not available in this Pi Browser version. Please update Pi Browser.");
  }

  const ads = window.Pi.Ads;
  const readiness = await withTimeout(
    ads.isAdReady("rewarded"),
    "Pi rewarded ad availability check", 15000,
  );

  if (!readiness.ready) {
    const request = await withTimeout(
      ads.requestAd("rewarded"),
      "Pi rewarded ad request", 30000,
    );
    if (request.result !== "AD_LOADED") {
      throw new Error("No rewarded ad is available right now. Please try again later.");
    }
  }

  const result = await withTimeout(
    ads.showAd("rewarded") as Promise<PiRewardedAdResult>,
    "Pi rewarded ad", 60000,
  );

  if (!result || result.type !== "rewarded" || typeof result.result !== "string") {
    throw new Error("Pi Ads returned an invalid response. Please try again.");
  }

  return result;
}
