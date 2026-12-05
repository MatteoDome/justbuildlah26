import { NextResponse } from "next/server";

interface CouponRequestBody {
  code?: unknown;
}

export async function POST(request: Request): Promise<NextResponse> {
  let code = "";
  try {
    const body = (await request.json()) as CouponRequestBody;
    if (typeof body.code === "string") {
      code = body.code.trim();
    }
  } catch {
    // Ignore malformed JSON and still return the upstream timeout error
  }

  void code;

  return NextResponse.json(
    { error: "CouponValidationServiceTimeout: upstream promo engine failed" },
    { status: 500 }
  );
}
