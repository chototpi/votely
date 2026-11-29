import { NextRequest, NextResponse } from "next/server";
import { forwardVotelyPaymentRequest } from "@/lib/server/votely-backend";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const uid = typeof body.uid === "string" ? body.uid.trim() : "";
    const accessToken = typeof body.accessToken === "string" ? body.accessToken : "";
    const claimId = typeof body.claimId === "string" ? body.claimId.trim() : "";

    if (!uid || uid.length > 128 || !accessToken || accessToken.length > 4096 ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claimId)) {
      return NextResponse.json(
        { success: false, error: "Invalid temporary rewarded ad claim." },
        { status: 400 },
      );
    }

    return forwardVotelyPaymentRequest(
      "/api/votely/vt/reward-ad",
      { accessToken, claimId },
      uid,
    );
  } catch (error) {
    console.error("[Votely Ads] Invalid reward request:", error);
    return NextResponse.json(
      { success: false, error: "Unable to process the rewarded ad." },
      { status: 400 },
    );
  }
}
