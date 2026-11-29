# Votely Pi payment test - demo-aligned frontend changes

## What changed
- Added `components/pi-sdk-loader.tsx` to load `https://sdk.minepi.com/pi-sdk.js` statically with Next.js `beforeInteractive`.
- The loader initializes the SDK after it is ready using the Pi Core Team demo's exact configuration: `Pi.init({ version: "2.0" })`.
- Updated `lib/pi-sdk.ts`: core SDK is no longer dynamically injected; `initializePiSDK()` only initializes the preloaded SDK. Pi Ads remains lazy-loaded separately.
- Added the loader to `app/layout.tsx`, so Pi SDK is available to both Pi sign-in and payment pages.
- Kept the isolated 0.1 Pi Mainnet test page and HMAC proxy endpoints. No VT credit or wallet/database mutation is added by the frontend.

## Required backend validator correction
The Pi Core Team demo's `PaymentDTO` does not define a `direction` property. Do not require `payment.direction === "user_to_app"` in the test API. Validate the documented fields instead: `identifier`, `user_uid`, `amount`, `metadata`, and `status`. Use the payment direction only if the live Pi Platform API response actually provides a documented field for it.

## Deploy
1. Merge these files into the Votely project.
2. Run `npm run build`.
3. Deploy to Vercel.
4. Open `/pi-payment-test` inside Pi Browser.
