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
    // Deposit links from invoice-link.html: dep=50 means amount is the deposit and items are the full invoice.
    const depP = Math.round(Number(url.searchParams.get("dep")) || 0);
    const isDep = depP > 0 && depP < 100;
    const label = (isDep ? `${depP}% deposit · ` : "") + (inv ? `Oh Wau, Patitas! invoice ${inv}` : "Oh Wau, Patitas! pet care");
    // Optional invoice lines "Full groom|85~Travel fee|10". Shown one by one at checkout only when
    // every line is positive and they add up to the amount; otherwise one line with the total.
    const rawItems = (url.searchParams.get("items") || "").split("~").slice(0, 12).map((x) => {
      const i = x.lastIndexOf("|");
      return i < 1 ? null : { n: x.slice(0, i).replace(/[^\p{L}\p{N} .,#'&()+\/-]/gu, "").trim().slice(0, 60), c: Math.round(Number(x.slice(i + 1)) * 100) };
    }).filter((x) => x && x.n && Number.isFinite(x.c));
    const itemize = !isDep && rawItems.length > 1 && rawItems.every((x) => x.c >= 1) && rawItems.reduce((t, x) => t + x.c, 0) === amtCents;
    const lines = itemize ? [...rawItems] : [{ n: label, c: amtCents, d: name ? `For ${name}` : "" }];
    if (tipCents >= 50 && !isDep) lines.push({ n: "Tip for your pet's care team", c: tipCents });
    // Optional gift for Paws Fur Recovery chosen on the pay page. Capped at $500.
    const giftCents = Math.round(Math.min(Math.max(Number(url.searchParams.get("gift")) || 0, 0), 500) * 100);
    if (giftCents >= 100) lines.push({ n: "Gift for Paws Fur Recovery rescue pups 💕", c: giftCents, d: "100% goes to Paws Fur Recovery" });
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
      ...(isDep ? { dep: String(depP) } : {}),
      ...(rawItems.length ? { items: rawItems.map((x) => `${x.n}|${(x.c / 100).toFixed(2)}`).join("~") } : {}) });
    const form = new URLSearchParams({
      mode: "payment",
      ...li,
      ...(tipCents >= 50 && !isDep ? { "metadata[tip]": (tipCents / 100).toFixed(2) } : {}),
      ...(isDep ? { "metadata[deposit]": `${depP}%` } : {}),
      ...(giftCents >= 100 ? { "metadata[gift_pfr]": (giftCents / 100).toFixed(2), "payment_intent_data[metadata][gift_pfr]": (giftCents / 100).toFixed(2) } : {}),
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

  // Older bookings are files on the site; new ones are on the repo's client-links branch (no deploy per client).
  const load = async (u) => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
  const b = (await load(`${site}/bookings/${code}.json`)) ||
    (await load(`https://raw.githubusercontent.com/gigliolimia/OhWauWebsite/client-links/bookings/${code}.json`));
  if (!b) return json({ error: "booking not found" }, 404);

  // Deposits (Paw Promise 2026-12-14), same rule as booking.html: grooming and boarding charge a 50% deposit now,
  // unless the booking says "deposit": false (full amount) or a number (that percent), or a deposit was already paid.
  // ?full=1: the client chose to pay the whole amount now instead of the deposit.
  const dep = url.searchParams.get("full") !== "1" && b.status !== "paid" && !b.depositPaid && b.deposit !== false && b.deposit !== 0 &&
    (typeof b.deposit === "number" || b.deposit === true || /groom|board/i.test(b.service || ""));
  const pct = typeof b.deposit === "number" && b.deposit > 0 && b.deposit < 100 ? b.deposit : 50;
  const r2 = (n) => Math.round(n * 100) / 100;

  // Stop double charges (María 12/18 paid her deposit 3 times): if Stripe already has a successful payment
  // of the same kind (deposit or full) for this booking, don't open another checkout.
  const kind = dep ? "dep" : "full";
  // A booking can say which ways the full amount may be paid (María 1/16: full only by Zelle).
  if (!dep && url.searchParams.get("full") === "1" && !b.depositPaid && Array.isArray(b.fullMethods) && !b.fullMethods.includes("card")) return json({ error: "card is for the deposit only" }, 400);
  try {
    const q = new URLSearchParams({ query: `metadata['booking']:'${code}' AND status:'succeeded'`, limit: "20" });
    const ps = await fetch(`https://api.stripe.com/v1/payment_intents/search?${q}`, { headers: { Authorization: `Bearer ${key}` } });
    const pj = await ps.json();
    const hit = (pj.data || []).find((p) => (p.metadata?.kind || (/deposit/i.test(p.description || "") ? "dep" : "full")) === kind || (p.metadata?.kind || (/deposit/i.test(p.description || "") ? "dep" : "full")) === "full");
    if (hit) return json({ already: true, error: "already paid" }, 409);
  } catch (e) { /* if the check fails, still let the client pay */ }

  // María 12/18 paid, came back and paid again 44 and 60 seconds later. Payment search can lag up to a minute,
  // so also read this booking's recent Checkout sessions, which are always up to date.
  // A paid one of the same kind (or a full payment) stops a new charge; an open one for the same amount is reused,
  // so tapping Pay again never opens a second checkout.
  let reuse = null;
  try {
    const since = Math.floor(Date.now() / 1000) - 30 * 86400;
    const cl = await fetch(`https://api.stripe.com/v1/checkout/sessions?limit=100&created[gte]=${since}`, { headers: { Authorization: `Bearer ${key}` } });
    const cj = await cl.json();
    const mine = (cj.data || []).filter((x) => x.client_reference_id === code);
    const kindOf = (x) => x.metadata?.kind || (x.metadata?.deposit ? "dep" : "full");
    if (mine.some((x) => x.payment_status === "paid" && (kindOf(x) === kind || kindOf(x) === "full")))
      return json({ already: true, error: "already paid" }, 409);
    reuse = mine.find((x) => x.status === "open" && kindOf(x) === kind && x.url && x.expires_at - Date.now() / 1000 > 600) || null;
  } catch (e) { /* if the check fails, still let the client pay */ }

  const amount = dep ? r2(Number(b.total) * pct / 100) : Number(b.total);
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(cents) || cents < 50) return json({ error: "bad amount" }, 400);

  // Optional tip (dollars) chosen on the page; capped so a typo can't overcharge. No tip on a deposit (it comes after the service).
  const tipCents = dep ? 0 : Math.round(Math.min(Math.max(Number(url.searchParams.get("tip")) || 0, 0), Math.max(Number(b.total) * 2, 100)) * 100);

  // Optional gift for Paws Fur Recovery added on the booking page. Capped at $500.
  const giftCents = Math.round(Math.min(Math.max(Number(url.searchParams.get("gift")) || 0, 0), 500) * 100);
  if (reuse && reuse.amount_total === cents + (tipCents >= 50 ? tipCents : 0) + (giftCents >= 100 ? giftCents : 0)) return json({ url: reuse.url, reused: true });
  const es = b.lang === "es";
  const gi = tipCents >= 50 ? 2 : 1;
  const form = new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": String(cents),
    "line_items[0][price_data][product_data][name]": `${dep ? pct + "% deposit: " : ""}${b.service || "Pet care"} for ${b.pets} (${b.invoiceNumber})`,
    "line_items[0][price_data][product_data][description]": `Oh Wau, Patitas! invoice ${b.invoiceNumber} for ${b.client}` +
      (dep ? `. Total $${Number(b.total).toFixed(2)}; the rest, $${r2(Number(b.total) - amount).toFixed(2)}, is paid later.` : ""),
    ...(tipCents >= 50 ? {
      "line_items[1][quantity]": "1",
      "line_items[1][price_data][currency]": "usd",
      "line_items[1][price_data][unit_amount]": String(tipCents),
      "line_items[1][price_data][product_data][name]": `Tip for ${b.pets}'s care team 💕`,
      "metadata[tip]": (tipCents / 100).toFixed(2),
    } : {}),
    ...(giftCents >= 100 ? {
      [`line_items[${gi}][quantity]`]: "1",
      [`line_items[${gi}][price_data][currency]`]: "usd",
      [`line_items[${gi}][price_data][unit_amount]`]: String(giftCents),
      [`line_items[${gi}][price_data][product_data][name]`]: "Gift for Paws Fur Recovery rescue pups 💕",
      [`line_items[${gi}][price_data][product_data][description]`]: "100% goes to Paws Fur Recovery",
      "metadata[gift_pfr]": (giftCents / 100).toFixed(2),
    } : {}),
    success_url: `${site}/booking.html?b=${code}&paid=${dep ? "dep" : "1"}`,
    cancel_url: `${site}/booking.html?b=${code}`,
    client_reference_id: code,
    "metadata[booking]": code,
    "metadata[kind]": kind,
    ...(es ? { locale: "es" } : {}),
    "metadata[invoice]": b.invoiceNumber || "",
    "metadata[client]": b.client || "",
    ...(dep ? { "metadata[deposit]": `${pct}% of $${Number(b.total).toFixed(2)}` } : {}),
    "payment_intent_data[description]": `Oh Wau, Patitas! ${dep ? pct + "% deposit · " : ""}${b.invoiceNumber} · ${b.client} · ${b.pets}`,
    "payment_intent_data[metadata][booking]": code,
    "payment_intent_data[metadata][kind]": kind,
    // Card on file: save the card so the rest of the bill, add-ons, tip or Paw Promise fees can be charged later.
    customer_creation: "always",
    "payment_intent_data[setup_future_usage]": "off_session",
    // We never see or keep card numbers: Stripe stores the card and we only get a reference to charge it.
    "custom_text[submit][message]": es
      ? "Su tarjeta se guardará de forma segura con Stripe. Al pagar, autoriza a Oh Wau, Patitas! a cobrar a esta tarjeta el resto de su saldo, los extras, la propina, futuros servicios que usted reserve y cualquier cargo de la Promesa Patitas que firmó."
      : "Your card will be saved securely with Stripe. By paying, you allow Oh Wau, Patitas! to charge this card for the rest of your balance, add-ons, tip, future services you book, and any fees in the Paw Promise you signed.",
  });

  // Two taps within the same minute get the very same checkout (Stripe idempotency key).
  const raw = form.toString() + "|" + Math.floor(Date.now() / 60000);
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw))), (x) => x.toString(16).padStart(2, "0")).join("");
  const s = await fetch("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": `owp-${code}-${digest.slice(0, 32)}` },
    body: form,
  });
  const out = await s.json();
  if (!s.ok) return json({ error: out?.error?.message || "stripe error" }, 502);
  return json({ url: out.url });
};
