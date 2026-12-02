// POST /api/mollie — melding van Mollie dat de status van een betaling veranderde (webhook).
// Mollie stuurt enkel het id; we halen de betaling zelf op bij Mollie, zodat een valse melding niets doet.
// Betaald → inschrijving op "betaald", toegang, welkomstmail en factuur (Billit).
import { appDb } from "./_app.js";
import { mollieKlaar, haalBetaling, naBetaling } from "./_betaling.js";

const ok = () => new Response("ok", { status: 200 });

export async function onRequestPost({ request, env }) {
  if (!mollieKlaar(env)) return ok();
  let id = "";
  try { id = String((await request.formData()).get("id") || ""); } catch {}
  if (!/^tr_[A-Za-z0-9]+$/.test(id)) return ok();
  const d = await appDb(env);
  if (!d) return new Response("no_db", { status: 503 }); // Mollie probeert later opnieuw

  const p = await haalBetaling(env, id);
  const insId = p.metadata?.inschrijving;
  if (!insId) return ok();
  const row = await d.prepare(`SELECT * FROM inschrijving WHERE id = ?`).bind(insId).first();
  if (!row) return ok();

  if (p.status === "paid" && row.status !== "betaald") {
    // bedrag controleren: enkel het volledige bedrag telt
    if (Math.round(Number(p.amount?.value) * 100) < row.bedrag) return ok();
    const res = await d.prepare(`UPDATE inschrijving SET status = 'betaald', mollie_id = ?, gewijzigd = ? WHERE id = ? AND status != 'betaald'`)
      .bind(id, Date.now(), insId).run();
    if (res.meta?.changes) await naBetaling(env, d, request, { ...row, status: "betaald", mollie_id: id });
  }
  return ok();
}
