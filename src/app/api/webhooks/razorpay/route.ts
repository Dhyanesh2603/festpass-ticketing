import { NextResponse } from "next/server";
import {
  BookingError,
  confirmBookingPayment,
  recordPaymentFailure,
} from "@/lib/booking-service";
import { verifyWebhookSignature } from "@/lib/razorpay";

interface RazorpayWebhookBody {
  event?: string;
  payload?: {
    payment?: {
      entity?: {
        id?: string;
        order_id?: string;
        status?: string;
        error_description?: string;
      };
    };
    order?: {
      entity?: {
        id?: string;
      };
    };
  };
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature");

  const sigResult = verifyWebhookSignature(rawBody, signature);
  if (!sigResult.valid) {
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 400 }
    );
  }

  let body: RazorpayWebhookBody;
  try {
    body = JSON.parse(rawBody) as RazorpayWebhookBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const eventName = body.event || "";
  const paymentEntity = body.payload?.payment?.entity;
  const orderId =
    paymentEntity?.order_id || body.payload?.order?.entity?.id || "";
  const paymentId = paymentEntity?.id || "";

  try {
    if (eventName === "payment.captured" || eventName === "order.paid") {
      if (!orderId || !paymentId) {
        return NextResponse.json(
          { error: "Missing order_id or payment_id in webhook payload." },
          { status: 400 }
        );
      }

      const result = await confirmBookingPayment({
        razorpayOrderId: orderId,
        razorpayPaymentId: paymentId,
        source:
          sigResult.mode === "RAZORPAY_LIVE" ? "WEBHOOK" : "SIMULATOR_WEBHOOK",
        skipSignatureCheck: true,
        rawPayload: { event: eventName, mode: sigResult.mode },
      });

      return NextResponse.json({
        ok: true,
        outcome: result.outcome,
        message: result.message,
      });
    }

    if (eventName === "payment.failed") {
      if (orderId) {
        await recordPaymentFailure({
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId || undefined,
          reason:
            paymentEntity?.error_description ||
            "Payment failed (webhook notification).",
          source:
            sigResult.mode === "RAZORPAY_LIVE"
              ? "WEBHOOK_FAILED"
              : "SIMULATOR_WEBHOOK_FAILED",
        });
      }
      return NextResponse.json({ ok: true, outcome: "FAILURE_LOGGED" });
    }

    return NextResponse.json({ ok: true, ignored: true, event: eventName });
  } catch (err) {
    if (err instanceof BookingError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.status }
      );
    }
    console.error("POST /api/webhooks/razorpay error:", err);
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 }
    );
  }
}
