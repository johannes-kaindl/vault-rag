/** Attrappen-Endpunkt von Hand starten (läuft bis Strg-C).
 *   node scripts/messrahmen/start.mjs attrappe --port 9871 [--modus verdreht] [--dim 4096] */
import { arg, zahlArg } from "./cli";
import { ATTRAPPE_MODELL, starteAttrappe } from "./attrappe-lib";

const modus = arg("modus", "richtig") === "verdreht" ? "verdreht" : "richtig";
const a = await starteAttrappe({ port: zahlArg("port", 0), dim: zahlArg("dim", 4096), modus });
console.log(`Attrappe (${modus}) unter ${a.url}, Modell ${ATTRAPPE_MODELL}`);
