// GET /api/auth?t=... — inloglink uit de mail: logt de cursist in en stuurt door naar zijn portaal.
import { appDb, gebruikInloglink, userCookie } from "./_app.js";

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const d = await appDb(env);
  const email = d ? await gebruikInloglink(d, url.searchParams.get("t")) : null;
  if (!email || !env.ADMIN_PASSWORD) return new Response(null, { status: 303, headers: { Location: "/login?fout=link" } });
  return new Response(null, { status: 303, headers: { Location: url.searchParams.get("n") === "w" ? "/wachtwoord" : "/portaal", "Set-Cookie": await userCookie(env, email), "Cache-Control": "no-store" } });
}
