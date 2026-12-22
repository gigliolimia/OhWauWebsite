// Where a booking's info comes from. Nothing here is a public file:
//  - New clients: a private record in Stripe (metadata owp_booking + d0, d1, ... on a setup session, which cannot charge anyone and closes by itself).
//    The link code ends in the record's creation second in base 36, e.g. danielle-k4x9wq-tqgxyz, so one lookup finds it.
//    Making one never deploys the site.
//  - Older links: old-bookings.mjs, with phones, addresses and care notes already taken out.
// loadBooking never returns a client's phone, address, email, vet or care notes.
import old from "./old-bookings.mjs";

const PERSONAL = ["phone", "address", "email", "emergency", "emergencyName", "emergencyPhone", "vet", "food", "meds", "behavior", "vetLimit"];
export const scrub = (b) => {
  const es = b.lang === "es", p = { ...(b.prefill || {}) };
  for (const k of PERSONAL) if (p[k]) p[k] = k === "address" ? (es ? "la que ya tenemos" : "the one we already have") : k === "phone" ? "on file" : "";
  return { ...b, prefill: p };
};

export async function loadBooking(code, key) {
  if (Object.hasOwn(old, code)) return scrub(old[code]);
  const m = /^([a-z0-9-]+-[a-z0-9]{6})-([a-z0-9]{6,7})$/.exec(code);
  if (!m || !key) return null;
  const at = parseInt(m[2], 36);
  const q = new URLSearchParams({ limit: "100", "created[gte]": String(at), "created[lte]": String(at) });
  const r = await fetch(`https://api.stripe.com/v1/checkout/sessions?${q}`, { headers: { Authorization: `Bearer ${key}` } });
  if (!r.ok) return null;
  const s = ((await r.json()).data || []).find((x) => x.metadata?.owp_booking === m[1]);
  if (!s) return null;
  let raw = "";
  for (let i = 0; s.metadata["d" + i] !== undefined; i++) raw += s.metadata["d" + i];
  try { return scrub({ ...JSON.parse(raw), code }); } catch (e) { return null; }
}
