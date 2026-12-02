// POST /api/herinneringen — verstuurt de herinneringsmail een week voor elke fysieke opleiding (zie _herinnering.js).
// Wordt elke ochtend automatisch opgeroepen via GitHub Actions (.github/workflows/herinneringen.yml).
import { json } from "./_app.js";
import { verstuurHerinneringen } from "./_herinnering.js";

export async function onRequestPost({ env }) {
  return json(await verstuurHerinneringen(env));
}
