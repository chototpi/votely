import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
    const txid = typeof body.txid === "string" ? body.txid.trim() : "";

    if (
      !uid ||
      uid.length > 128 ||
      !accessToken ||
      accessToken.length > 4096 ||
      !paymentId ||
      paymentId.length > 256 ||
      !txid ||
      txid.length > 256
    ) {
      return NextResponse.json(
        { success: false, error: "Invalid Pi test completion request." },
        { status: 400 },
      );
    }

    return forwardVotelyPaymentRequest(
      "/api/votely/pi-test/complete",
      { uid, accessToken, paymentId, txid },
      uid,
    );
  } catch (error) {
    console.error("[Votely Pi test complete] Invalid request:", error);
    return NextResponse.json(
      { success: false, error: "Unable to process the Pi test completion." },
      { status: 400 },
    );
  }
}
