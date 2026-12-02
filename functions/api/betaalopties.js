// GET /api/betaalopties — welke betaalwijzen de klant kan kiezen (online via Bancontact en/of overschrijving).
import { json } from "./_app.js";
import { betaalopties } from "./_betaling.js";
export const onRequestGet = ({ env }) => json(betaalopties(env));
