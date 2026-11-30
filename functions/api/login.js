// POST /api/login  { email, password } — beheerlogin voor Jan en Koen.
// Cursistenaccounts bestaan nog niet: andere e-mailadressen krijgen voorlopig het prototype-portaal (gegevens enkel in de browser).
import { json, adminEmail, adminCookie, same, sameOrigin } from "./_app.js";

export async function onRequestPost({ request, env }) {
  if (!sameOrigin(request)) return json({ error: "origin" }, 403);
  let b = {};
  try { b = await request.json(); } catch { return json({ error: "body" }, 400); }
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");

  if (email === adminEmail(env)) {
    if (!env.ADMIN_PASSWORD) return json({ error: "no_password", message: "Het beheerwachtwoord (ADMIN_PASSWORD) is nog niet ingesteld." }, 503);
    if (password && (await same(password, env.ADMIN_PASSWORD))) {
      return json({ ok: true, role: "admin", redirect: "/beheer" }, 200, { "Set-Cookie": await adminCookie(env) });
    }
    await new Promise((r) => setTimeout(r, 600)); // vertraagt het raden van wachtwoorden
    return json({ error: "auth", message: "E-mailadres of wachtwoord klopt niet." }, 401);
  }
  return json({ ok: true, role: "cursist", redirect: "/portaal" });
}
