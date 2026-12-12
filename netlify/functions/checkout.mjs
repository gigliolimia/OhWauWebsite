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
  const site = process.env.URL || url.origin;
  const code = (url.searchParams.get("b") || "").replace(/[^a-z0-9-]/gi, "");

  // Pay page (pay.html): any invoice amount the client pays by card, e.g. pay.html?amount=85&inv=023-G1&name=Rose
  if (!code && url.searchParams.has("amount")) {
    const amt = Number(url.searchParams.get("amount"));
    if (!Number.isFinite(amt) || amt < 1 || amt > 5000) return json({ error: "bad amount" }, 400);
    const clean = (k, n) => (url.searchParams.get(k) || "").replace(/[^\p{L}\p{N} .,#'&-]/gu, "").trim().slice(0, n);
    const inv = clean("inv", 40), name = clean("name", 60);
    const phone = (url.searchParams.get("phone") || "").replace(/\D/g, "").slice(0, 15);
    const tip = Math.min(Math.max(Number(url.searchParams.get("tip")) || 0, 0), amt);
    const amtCents = Math.round(amt * 100), tipCents = Math.round(tip * 100);
    const label = inv ? `Oh Wau, Patitas! invoice ${inv}` : "Oh Wau, Patitas! pet care";
    // Optional invoice lines "Full groom|85~Travel fee|10". Shown one by one at checkout only when
    // every line is positive and they add up to the amount; otherwise one line with the total.
    const rawItems = (url.searchParams.get("items") || "").split("~").slice(0, 12).map((x) => {
      const i = x.lastIndexOf("|");
      return i < 1 ? null : { n: x.slice(0, i).replace(/[^\p{L}\p{N} .,#'&()+\/-]/gu, "").trim().slice(0, 60), c: Math.round(Number(x.slice(i + 1)) * 100) };
    }).filter((x) => x && x.n && Number.isFinite(x.c));
    const itemize = rawItems.length > 1 && rawItems.every((x) => x.c >= 1) && rawItems.reduce((t, x) => t + x.c, 0) === amtCents;
    const lines = itemize ? [...rawItems] : [{ n: label, c: amtCents, d: name ? `For ${name}` : "" }];
    if (tipCents >= 50) lines.push({ n: "Tip for your pet's care team 💕", c: tipCents });
    const li = {};
    lines.forEach((x, i) => {
      li[`line_items[${i}][quantity]`] = "1";
      li[`line_items[${i}][price_data][currency]`] = "usd";
      li[`line_items[${i}][price_data][unit_amount]`] = String(x.c);
      li[`line_items[${i}][price_data][product_data][name]`] = x.n;
      if (x.d) li[`line_items[${i}][price_data][product_data][description]`] = x.d;
    });
    // Send the client back to the same invoice (paid or not).
    const date = (url.searchParams.get("date") || "").replace(/[^0-9-]/g, "").slice(0, 10);
    const first = clean("first", 40) || name;
    const last = clean("last", 40);
    const back = new URLSearchParams({ amount: amt.toFixed(2), ...(inv ? { inv } : {}), ...(first ? { name: first } : {}), ...(last && first !== name ? { last } : {}), ...(date ? { date } : {}),
      ...(rawItems.length ? { items: rawItems.map((x) => `${x.n}|${(x.c / 100).toFixed(2)}`).join("~") } : {}) });
    const form = new URLSearchParams({
      mode: "payment",
      ...li,
      ...(tipCents >= 50 ? { "metadata[tip]": (tipCents / 100).toFixed(2) } : {}),
      success_url: `${site}/pay.html?paid=1&${back}`,
      cancel_url: `${site}/pay.html?${back}`,
      "metadata[source]": "pay-page",
      "metadata[invoice]": inv,
      "metadata[client]": name,
      "metadata[phone]": phone,
      "payment_intent_data[description]": `${label}${name ? " · " + name : ""}${phone ? " · " + phone : ""}`,
      "payment_intent_data[metadata][client]": name,
      "payment_intent_data[metadata][phone]": phone,
      "payment_intent_data[metadata][source]": "pay-page",
      "payment_intent_data[metadata][invoice]": inv,
    });
    const s = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const out = await s.json();
    if (!s.ok) return json({ error: out?.error?.message || "stripe error" }, 502);
    return json({ url: out.url });
  }

  if (!code) return json({ error: "missing booking code" }, 400);

  const res = await fetch(`${site}/bookings/${code}.json`, { cache: "no-store" });
  if (!res.ok) return json({ error: "booking not found" }, 404);
  const b = await res.json();

  const cents = Math.round(Number(b.total) * 100);
  if (!Number.isFinite(cents) || cents < 50) return json({ error: "bad amount" }, 400);

  // Optional tip (dollars) chosen on the page; capped so a typo can't overcharge.
  const tipCents = Math.round(Math.min(Math.max(Number(url.searchParams.get("tip")) || 0, 0), Math.max(Number(b.total) * 2, 100)) * 100);

  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": `${b.service || "Pet care"} for ${b.pets} (${b.invoiceNumber})`,
    "line_items[0][price_data][product_data][description]": `Oh Wau, Patitas! invoice ${b.invoiceNumber} for ${b.client}`,
    ...(tipCents >= 50 ? {
      "line_items[1][quantity]": "1",
      "line_items[1][price_data][currency]": "usd",
      "line_items[1][price_data][unit_amount]": String(tipCents),
      "line_items[1][price_data][product_data][name]": `Tip for ${b.pets}'s care team 💕`,
      "metadata[tip]": (tipCents / 100).toFixed(2),
    } : {}),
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
