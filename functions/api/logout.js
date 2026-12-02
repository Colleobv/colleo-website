import { clearAdminCookie, clearUserCookie } from "./_app.js";
export async function onRequest() {
  const h = new Headers({ Location: "/login" });
  h.append("Set-Cookie", clearAdminCookie);
  h.append("Set-Cookie", clearUserCookie);
  return new Response(null, { status: 303, headers: h });
}
