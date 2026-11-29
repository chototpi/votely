export const PI_NETWORK_CONFIG = {
  SDK_URL: "https://sdk.minepi.com/pi-sdk.js",
  // Must match the Pi Developer Portal app mode. Set NEXT_PUBLIC_PI_SANDBOX=true only when testing in the Pi Sandbox.
  SANDBOX: process.env.NEXT_PUBLIC_PI_SANDBOX === "true",
  CLIENT_ID: process.env.NEXT_PUBLIC_PI_CLIENT_ID ?? "-DVJnlKWdEt7PBAYWzsKee0g614YsEzCZp4rIUxoVto",
  REDIRECT_URI: process.env.NEXT_PUBLIC_PI_REDIRECT_URI ?? "https://votely-five.vercel.app/auth/pi/callback",
} as const;
