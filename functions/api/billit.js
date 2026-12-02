// POST /api/billit — melding van Billit dat een factuur wijzigde (webhook, aan te maken via het beheer).
// We vertrouwen de inhoud niet blindelings: we vragen de factuur zelf op bij Billit en kijken of ze betaald is.
import { appDb } from "./_app.js";
import { billitKlaar, controleerOverschrijvingen } from "./_betaling.js";

export async function onRequestPost({ request, env }) {
  if (!billitKlaar(env)) return new Response("ok");
  let b = {};
  try { b = await request.json(); } catch {}
  const id = b.OrderID ?? b.orderID ?? b.EntityID ?? b.Id ?? null;
  const d = await appDb(env);
  if (!d) return new Response("no_db", { status: 503 });
  if (id != null && /^\d+$/.test(String(id))) await controleerOverschrijvingen(env, d, request, [String(id)]);
  return new Response("ok");
}
