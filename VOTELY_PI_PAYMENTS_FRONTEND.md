# Votely Pi Mainnet Payments - Frontend Integration

## Packages
- `vt-100`: 100 VT for 1 Pi
- `vt-500`: 500 VT for 5 Pi
- `vt-1000`: 1,000 VT for 10 Pi

## Required frontend environment variable
Set this only after the DirectAdmin payment endpoints have been deployed and tested:

`NEXT_PUBLIC_VOTELY_VT_PURCHASES_ENABLED=true`

Until then, purchase buttons remain disabled to prevent creating Pi payments that cannot receive server-side approval/completion.

## Pi Platform SDK authentication
Votely uses the official Pi Platform JavaScript SDK directly (`https://sdk.minepi.com/pi-sdk.js`) with Mainnet configuration (`sandbox: false`). In Pi Browser, the payment flow obtains a native SDK session with `Pi.authenticate(["username", "payments"], onIncompletePaymentFound)` before calling `Pi.createPayment()`. The app does not use Pi App Studio or SDKLite. OAuth sign-in remains the ordinary-browser login path; it is not treated as a substitute for the native Pi Browser payments authorization.

## Vercel proxy endpoints
The frontend uses these same-origin routes:
- `POST /api/votely/vt/purchase/approve`
- `POST /api/votely/vt/purchase/complete`

They forward signed requests to the DirectAdmin backend using the existing `VOTELY_SERVICE_SECRET` HMAC scheme. The Server API Key remains server-side as `VOTELY_API_KEY`.

## Expected DirectAdmin backend endpoints
- `POST /api/votely/vt/purchase/approve`
- `POST /api/votely/vt/purchase/complete`

The backend must verify the Pi access token with `GET /v2/me`, confirm the UID matches the signed UID, verify the expected package amount and payment ownership, and use `VOTELY_API_KEY` for Pi Platform API approval/completion.

## Expected request body
Approval:
```json
{
  "uid": "verified-user-uid",
  "accessToken": "Pi-user-access-token",
  "paymentId": "Pi-payment-identifier",
  "packageId": "vt-100"
}
```

Completion adds:
```json
{
  "txid": "Pi-blockchain-transaction-id"
}
```

## Expected response
Approval:
```json
{ "success": true, "approved": true }
```

Completion:
```json
{ "success": true, "completed": true, "credited": true, "balance": 100 }
```

The backend must be idempotent: Pi SDK may retry approval/completion callbacks. VT must be credited only after a successful Pi Platform `/complete` response and a database transaction that prevents duplicate credits.
