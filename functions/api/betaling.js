// GET /api/betaling?id=… — status van een inschrijving voor de bedankpagina na het betalen.
// POST /api/betaling {id} — nieuwe betaallink als de eerste betaling mislukte of geannuleerd werd.
// Geeft enkel de status terug, geen persoonsgegevens.
import { appDb, json, sameOrigin } from "./_app.js";
import { mollieKlaar, haalBetaling, maakBetaling } from "./_betaling.js";

async function rij(env, id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const d = await appDb(env);
  if (!d) return null;
  return { d, row: await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(id).first() };
}

export async function onRequestGet({ request, env }) {
  const id = new URL(request.url).searchParams.get("id") || "";
  const x = await rij(env, id);
  if (!x || !x.row) return json({ error: "onbekend" }, 404);
  let betaling = null;
  if (x.row.status !== "betaald" && x.row.mollie_id && mollieKlaar(env)) {
    try { betaling = (await haalBetaling(env, x.row.mollie_id)).status; } catch {}
  }
  return json({ status: x.row.status, betaling });
}

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  if (!mollieKlaar(env)) return json({ error: "geen_mollie" }, 503);
  let b = {}; try { b = await request.json(); } catch {}
  const x = await rij(env, String(b.id || ""));
  if (!x || !x.row) return json({ error: "onbekend" }, 404);
  if (x.row.status !== "nieuw") return json({ status: x.row.status });
  if (x.row.mollie_id) {
    try { const p = await haalBetaling(env, x.row.mollie_id); if (p.status === "open" && p._links?.checkout?.href) return json({ checkout: p._links.checkout.href }); } catch {}
  }
  return json({ checkout: await maakBetaling(env, x.d, request, x.row) });
}
