import { initializePiSDK } from "@/lib/pi-sdk";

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
  await withTimeout(initializePiSDK(), "Pi SDK initialization", 15000);

  if (!window.Pi?.Ads) {
    throw new Error("Pi Ads are not available in this Pi Browser version. Please update Pi Browser.");
  }

  const result = await withTimeout(
    window.Pi.Ads.showAd("rewarded") as Promise<PiRewardedAdResult>,
    "Pi rewarded ad", 60000,
  );

  if (!result || result.type !== "rewarded" || typeof result.result !== "string") {
    throw new Error("Pi Ads returned an invalid response. Please try again.");
  }

  return result;
}
