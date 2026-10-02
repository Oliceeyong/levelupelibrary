import { createFileRoute } from "@tanstack/react-router";
import { createHmac, timingSafeEqual } from "crypto";

export const Route = createFileRoute("/api/public/paystack-webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const body = await request.text();
        const sig = request.headers.get("x-paystack-signature") ?? "";
        const expected = createHmac("sha512", process.env["PAYSTACK_SECRET_KEY"] ?? "")
          .update(body)
          .digest("hex");
        const a = Buffer.from(sig);
        const b = Buffer.from(expected);
        if (a.length !== b.length || !timingSafeEqual(a, b)) {
          return new Response("Invalid signature", { status: 401 });
        }
        let event: any;
        try {
          event = JSON.parse(body);
        } catch {
          return new Response("Bad request", { status: 400 });
        }
        const ref = event?.data?.reference;
        if (event?.event === "charge.success" && typeof ref === "string" && ref.startsWith("LVL-")) {
          const { settlePayment } = await import("@/lib/payments.server");
          await settlePayment(ref); // re-verifies with Paystack before granting
        }
        return new Response("ok");
      },
    },
  },
});
