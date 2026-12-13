import { createHash, createHmac, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
const BACKEND_URL = process.env.VOTELY_BACKEND_URL || "https://chototpi.site/register-backend";
const SERVICE_SECRET = process.env.VOTELY_SERVICE_SECRET;

export async function POST(request: NextRequest) {
  try {
    const form = await request.formData();
    const uid = String(form.get("uid") || "").trim();
    const accessToken = String(form.get("accessToken") || "");
    const image = form.get("image");
    if (!uid || uid.length > 255 || !accessToken || accessToken.length > 4096 || !(image instanceof File)) {
      return NextResponse.json({ success: false, error: "INVALID_UPLOAD", message: "Invalid image upload or Pi session." }, { status: 400 });
    }
    if (image.size < 1 || image.size > 10 * 1024 * 1024) {
      return NextResponse.json({ success: false, error: "IMAGE_TOO_LARGE", message: "Image must be 10 MB or smaller." }, { status: 413 });
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(image.type)) {
      return NextResponse.json({ success: false, error: "INVALID_IMAGE", message: "Only JPG, PNG, and WebP images are accepted." }, { status: 400 });
    }
    if (!SERVICE_SECRET) {
      return NextResponse.json({ success: false, error: "SERVICE_NOT_CONFIGURED" }, { status: 503 });
    }

    const endpoint = "/api/votely/polls/image";
    const timestamp = String(Date.now());
    const requestId = randomUUID();
    // The backend's JSON parser intentionally skips image/* bodies; its signed empty-body hash is "{}".
    const bodyHash = createHash("sha256").update("{}").digest("hex");
    const signaturePayload = ["POST", endpoint, timestamp, requestId, bodyHash, uid].join("\n");
    const signature = createHmac("sha256", SERVICE_SECRET).update(signaturePayload).digest("hex");

    const response = await fetch(`${BACKEND_URL}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": image.type,
        "X-Votely-Timestamp": timestamp,
        "X-Votely-Request-Id": requestId,
        "X-Votely-Signature": signature,
        "X-Votely-User-Uid": uid,
        "X-Pi-Access-Token": accessToken,
      },
      body: await image.arrayBuffer(),
      cache: "no-store",
      signal: AbortSignal.timeout(60000),
    });
    const result = await response.json().catch(() => ({ success: false, error: "Invalid backend response." }));
    return NextResponse.json(result, { status: response.status });
  } catch (error) {
    console.error("[Votely image proxy] Upload failed:", error);
    return NextResponse.json({ success: false, error: "UPLOAD_FAILED", message: "Unable to upload the image." }, { status: 502 });
  }
}
