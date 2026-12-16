// GET /api/betaalopties — welke betaalwijzen de klant kan kiezen (online via Bancontact en/of overschrijving),
// en of Colleo btw aanrekent (btw.plichtig, zie BTW in _app.js).
import { json, appDb, btwStatus } from "./_app.js";
import { betaalopties } from "./_betaling.js";
export const onRequestGet = async ({ env }) => {
  let d = null; try { d = await appDb(env); } catch {}
  return json({ ...betaalopties(env), btw: await btwStatus(env, d) });
};
