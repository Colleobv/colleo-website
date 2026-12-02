// POST /api/wachtwoord { wachtwoord } — ingelogde cursist kiest of wijzigt zijn wachtwoord.
import { appDb, json, sameOrigin, currentUser, zetWachtwoord, checkWachtwoord, WACHTWOORD_MIN } from "./_app.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  const email = await currentUser(request, env);
  if (!email) return json({ error: "auth", message: "Je sessie is verlopen. Vraag een nieuwe link aan via colleo.be/login." }, 401);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const pw = String(b.wachtwoord || "");
  if (pw.length < WACHTWOORD_MIN) return json({ error: "kort", message: `Kies een wachtwoord van minstens ${WACHTWOORD_MIN} tekens.` }, 422);
  if (pw.length > 200) return json({ error: "lang", message: "Dat wachtwoord is te lang." }, 422);
  if (pw.toLowerCase() === email) return json({ error: "zwak", message: "Kies een wachtwoord dat niet je e-mailadres is." }, 422);
  const d = await appDb(env);
  if (!d) return json({ error: "no_db" }, 503);
  // Vanuit het profiel: huidig wachtwoord moet kloppen (via een link uit de mail is dat niet nodig).
  if (b.huidig !== undefined && (await checkWachtwoord(d, email, String(b.huidig))) === false) {
    return json({ error: "huidig", message: "Je huidige wachtwoord klopt niet." }, 401);
  }
  await zetWachtwoord(d, email, pw);
  return json({ ok: true, redirect: "/portaal" });
}
