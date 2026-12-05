// Creates a Stripe Checkout page for a booking, with the exact amount from bookings/<code>.json.
// Needs one Netlify environment variable: STRIPE_SECRET_KEY (from Stripe > Developers > API keys).
// The booking page calls POST /.netlify/functions/checkout?b=<code> and sends the client to the returned url.

export default async (req) => {
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  if (req.method !== "POST") return json({ error: "use POST" }, 405);

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return json({ error: "card payments are not set up yet" }, 503);

  const url = new URL(req.url);
  const code = (url.searchParams.get("b") || "").replace(/[^a-z0-9-]/gi, "");
  if (!code) return json({ error: "missing booking code" }, 400);

  const site = process.env.URL || url.origin;
  const res = await fetch(`${site}/bookings/${code}.json`, { cache: "no-store" });
  if (!res.ok) return json({ error: "booking not found" }, 404);
  const b = await res.json();

  const cents = Math.round(Number(b.total) * 100);
  if (!Number.isFinite(cents) || cents < 50) return json({ error: "bad amount" }, 400);
  // Optional tip chosen on the booking page (capped at 50% of the total, max $500).
  let tipCents = Math.round(Number(url.searchParams.get("tip") || 0) * 100);
  if (!Number.isFinite(tipCents) || tipCents < 0) tipCents = 0;
  tipCents = Math.min(tipCents, Math.round(cents * 0.5), 50000);

  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": `${b.service || "Pet care"} for ${b.pets} (${b.invoiceNumber})`,
    "line_items[0][price_data][product_data][description]": `Oh Wau, Patitas! invoice ${b.invoiceNumber} for ${b.client}`,
    ...(tipCents > 0 ? {
      "line_items[1][quantity]": "1",
      "line_items[1][price_data][currency]": "usd",
      "line_items[1][price_data][unit_amount]": String(tipCents),
      "line_items[1][price_data][product_data][name]": "Tip for the care team 💕",
    } : {}),
    "metadata[tip]": (tipCents / 100).toFixed(2),
    success_url: `${site}/booking.html?b=${code}&paid=1`,
    cancel_url: `${site}/booking.html?b=${code}`,
    client_reference_id: code,
    "metadata[booking]": code,
    "metadata[invoice]": b.invoiceNumber || "",
    "metadata[client]": b.client || "",
    "payment_intent_data[description]": `Oh Wau, Patitas! ${b.invoiceNumber} · ${b.client} · ${b.pets}`,
    "payment_intent_data[metadata][booking]": code,
  });

  const s = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
  const out = await s.json();
  if (!s.ok) return json({ error: out?.error?.message || "stripe error" }, 502);
  return json({ url: out.url });
};
