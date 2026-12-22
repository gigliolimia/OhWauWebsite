// GET /.netlify/functions/booking?b=<code> -> the quote shown on booking.html (no phone, address or care notes)
import { loadBooking } from "../lib/bookings.mjs";

export default async (req) => {
  const code = (new URL(req.url).searchParams.get("b") || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 80);
  let b = null, status = 404;
  try { b = await loadBooking(code, process.env.STRIPE_SECRET_KEY); } catch (e) { status = 502; }
  return new Response(JSON.stringify(b || { error: "booking not found" }), {
    status: b ? 200 : status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
  });
};
