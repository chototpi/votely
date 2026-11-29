"use client";

import Script from "next/script";
import { initializePiSDK } from "@/lib/pi-sdk";
import { PI_NETWORK_CONFIG } from "@/lib/system-config";

export function PiSdkLoader() {
  return (
    <Script
      src={PI_NETWORK_CONFIG.SDK_URL}
      strategy="beforeInteractive"
      onReady={() => {
        void initializePiSDK().catch((error) => {
          console.error("[Votely] Pi SDK initialization failed:", error);
        });
      }}
      onError={() => {
        console.error("[Votely] Unable to load the official Pi SDK script.");
      }}
    />
  );
}
