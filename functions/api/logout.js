import { clearAdminCookie } from "./_app.js";
export async function onRequest() {
  return new Response(null, { status: 303, headers: { Location: "/login", "Set-Cookie": clearAdminCookie } });
}
