import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const paymentId = typeof body.paymentId === "string" ? body.paymentId.trim() : "";
    const packageId = typeof body.packageId === "string" ? body.packageId.trim() : "";

    if (!uid || uid.length > 128 || !accessToken || accessToken.length > 4096 || !paymentId || paymentId.length > 256 || !packageId) {
      return NextResponse.json(
        { success: false, error: "Invalid payment request." },
        { status: 400 },
      );
    }

    const payload: Record<string, unknown> = {
      uid,
      accessToken,
      paymentId,
      packageId,
    };
    const txid = typeof body.txid === "string" ? body.txid.trim() : "";
    if (!txid || txid.length > 256) {
      return NextResponse.json(
        { success: false, error: "Invalid blockchain transaction ID." },
        { status: 400 },
      );
    }
    payload.txid = txid;

    return forwardVotelyPaymentRequest(
      "/api/votely/vt/purchase/complete",
      payload,
      uid,
    );
  } catch (error) {
    console.error("[Votely payment complete] Invalid request:", error);
    return NextResponse.json(
      { success: false, error: "Unable to process the payment request." },
      { status: 400 },
    );
  }
}
