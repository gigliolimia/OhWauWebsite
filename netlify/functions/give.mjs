// Donation page (give.html) for local nonprofit rescues.
// GET  /.netlify/functions/give            -> { raised, goal } counted from real gifts
// POST /.netlify/functions/give?amount=15  -> { url } Stripe Checkout for that gift
// Uses the same STRIPE_SECRET_KEY as checkout.mjs.
//
// How "raised" is counted:
//   rescue.json "raised" (everything collected through the "updated" day, Florida time)
//   + every paid Stripe gift after that day (gifts added to a booking or invoice, the gift link, and this page)
//   + gifts by Zelle, Cash App, PayPal or cash, kept as "offline_gifts" on the Stripe gift link (no site deploy needed)
const LINK = "plink_1UoU1GBsFFURu5YNOGsogvdF";

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extra } });

export const giftCents = (s) => {
  if (s.payment_status !== "paid") return 0;
  const m = s.metadata || {};
  const c = m.gift_pfr ? Math.round(Number(m.gift_pfr) * 100) : m.kind === "rescue-gift" ? s.amount_total : 0;
  if (!Number.isFinite(c) || c <= 0) return 0;
  return s.payment_intent?.latest_charge?.refunded ? 0 : c;
};

export default async (req) => {
  const key = process.env.STRIPE_SECRET_KEY;
  const url = new URL(req.url);
  const site = process.env.URL || url.origin;
  const auth = { Authorization: `Bearer ${key}` };

  if (req.method === "GET") {
    let base = { raised: 0, goal: 500, updated: "2026-12-17" };
    try { base = { ...base, ...(await (await fetch(`${site}/rescue.json`, { cache: "no-store" })).json()) }; } catch (e) {}
    let cents = Math.round(Number(base.raised) * 100) || 0, goal = Number(base.goal) || 500, live = false;
    if (key) {
      try {
        const since = Math.floor(Date.parse(`${base.updated}T00:00:00-05:00`) / 1000) + 86400;
        let after = "", sum = 0;
        for (let i = 0; i < 20; i++) {
          const q = new URLSearchParams({ limit: "100", status: "complete", "created[gte]": String(since), "expand[]": "data.payment_intent.latest_charge", ...(after ? { starting_after: after } : {}) });
          const r = await fetch(`https://api.stripe.com/v1/checkout/sessions?${q}`, { headers: auth });
          if (!r.ok) throw new Error("stripe " + r.status);
          const p = await r.json();
          for (const s of p.data) sum += giftCents(s);
          if (!p.has_more || !p.data.length) break;
          after = p.data[p.data.length - 1].id;
        }
        cents += sum; live = true;
      } catch (e) { console.log("gift count failed:", e.message); }
      try {
        const r = await fetch(`https://api.stripe.com/v1/payment_links/${LINK}`, { headers: auth });
        if (r.ok) {
          const m = (await r.json()).metadata || {};
          if (Number(m.offline_gifts) > 0) cents += Math.round(Number(m.offline_gifts) * 100);
          if (Number(m.goal) > 0) goal = Number(m.goal);
        }
      } catch (e) {}
    }
    return json({ raised: cents / 100, goal, live });
  }

  if (req.method !== "POST") return json({ error: "use GET or POST" }, 405);
  if (!key) return json({ error: "card payments are not set up yet" }, 503);
  const amt = Number(url.searchParams.get("amount"));
  if (!Number.isFinite(amt) || amt < 1 || amt > 500) return json({ error: "bad amount" }, 400);
  const es = url.searchParams.get("lang") === "es";
  const cents = String(Math.round(amt * 100));
  const form = new URLSearchParams({
    mode: "payment",
    submit_type: "donate",
    locale: es ? "es" : "en",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": "usd",
    "line_items[0][price_data][unit_amount]": cents,
    "line_items[0][price_data][product_data][name]": es ? "Regalo para rescates locales" : "Gift for local nonprofit rescues",
    "custom_text[submit][message]": es
      ? "Oh Wau, Patitas! junta los regalos y los dona a rescates locales sin fines de lucro a fin de año 💖🐾"
      : "Oh Wau, Patitas! collects the gifts and donates them to local nonprofit rescues at the end of the year 💖🐾",
    success_url: `${site}/give.html?thanks=1${es ? "&lang=es" : ""}`,
    cancel_url: `${site}/give.html${es ? "?lang=es" : ""}`,
    "metadata[kind]": "rescue-gift",
    "metadata[rescue]": "Local nonprofit rescues",
    "metadata[source]": "give-page",
    "payment_intent_data[description]": "Rescue gift for local nonprofit rescues (via Oh Wau, Patitas!)",
    "payment_intent_data[metadata][kind]": "rescue-gift",
    "payment_intent_data[metadata][rescue]": "Local nonprofit rescues",
    "payment_intent_data[metadata][source]": "give-page",
  });
  const r = await fetch("https://api.stripe.com/v1/checkout/sessions", { method: "POST", headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" }, body: form });
  const out = await r.json();
  if (!r.ok) return json({ error: out?.error?.message || "stripe error" }, 502);
  return json({ url: out.url });
};
