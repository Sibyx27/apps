// Usage : node creer-code.mjs https://ADRESSE-DU-WORKER thiam
// Affiche 1) la ligne à coller dans la base D1, 2) le code de connexion du salon. Ne JAMAIS publier le code.
import { randomBytes, createHash } from "node:crypto";
const [u, s] = process.argv.slice(2);
if (!/^https?:\/\//.test(u || "") || !/^[a-z0-9-]+$/.test(s || "")) { console.error("Usage : node creer-code.mjs https://adresse salon"); process.exit(1); }
const j = randomBytes(24).toString("hex");
console.log(`INSERT INTO salons (salon, jeton) VALUES ('${s}', '${createHash("sha256").update(j).digest("hex")}') ON CONFLICT (salon) DO UPDATE SET jeton = excluded.jeton;`);
console.log(Buffer.from(JSON.stringify({ u: u.replace(/\/$/, ""), s, j })).toString("base64"));
