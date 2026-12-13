import { createHash, createHmac, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

const BACKEND_URL = process.env.VOTELY_BACKEND_URL || "https://chototpi.site/register-backend";
const SERVICE_SECRET = process.env.VOTELY_SERVICE_SECRET;

export async function forwardVotelyPaymentRequest(
  endpoint: string,
  payload: Record<string, unknown>,
  uid: string,
) {
  if (!SERVICE_SECRET) {
    return NextResponse.json(
      { success: false, error: "The Votely service authentication is not configured." },
      { status: 503 },
    );
  }

  const timestamp = String(Date.now());
  const requestId = randomUUID();
  const body = JSON.stringify(payload);
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const signaturePayload = ["POST", endpoint, timestamp, requestId, bodyHash, uid].join("\n");
  const signature = createHmac("sha256", SERVICE_SECRET).update(signaturePayload).digest("hex");

  try {
    const response = await fetch(`${BACKEND_URL}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Votely-Timestamp": timestamp,
        "X-Votely-Request-Id": requestId,
        "X-Votely-Signature": signature,
        "X-Votely-User-Uid": uid,
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });

    const result = await response.json().catch(() => ({
      success: false,
      error: "The Votely backend returned an invalid response.",
    }));

    return NextResponse.json(result, { status: response.status });
  } catch (error) {
    console.error("[Votely payment proxy] Backend request failed:", error);
    return NextResponse.json(
      { success: false, error: "Unable to reach the Votely payment server." },
      { status: 502 },
    );
  }
}
