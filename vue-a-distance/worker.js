// SIBYX — cahier en ligne de la « vue à distance » (Cloudflare Worker + base D1).
// Il range des boîtes déjà fermées à clé par la tablette : il ne peut pas les lire.
const ORIGINES = ["https://sibyx27.github.io", "https://sibyxdigital.com"];
const PAGE = 200, MAX_ENVOI = 250, MAX_CORPS = 1500000;

const empreinte = async t => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))]
  .map(x => x.toString(16).padStart(2, "0")).join("");

export default {
  async fetch(req, env) {
    const o = req.headers.get("origin") || "";
    const h = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "vary": "Origin" };
    if (ORIGINES.includes(o)) {
      h["access-control-allow-origin"] = o;
      h["access-control-allow-headers"] = "content-type";
      h["access-control-allow-methods"] = "POST, OPTIONS";
      h["access-control-max-age"] = "86400";
    }
    const rep = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: h });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: h });
    if (new URL(req.url).pathname !== "/sync" || req.method !== "POST") return rep({ erreur: "Adresse inconnue" }, 404);
    try {
      const txt = await req.text();
      if (txt.length > MAX_CORPS) return rep({ erreur: "Envoi trop gros" }, 413);
      let d; try { d = JSON.parse(txt); } catch { return rep({ erreur: "Demande illisible" }, 400); }
      const { salon, jeton, envoi, depuis } = d || {};
      if (typeof salon !== "string" || typeof jeton !== "string" || !Array.isArray(envoi) || !Number.isSafeInteger(depuis) || depuis < 0)
        return rep({ erreur: "Demande incomplète" }, 400);
      const s = await env.DB.prepare("SELECT jeton FROM salons WHERE salon = ?1").bind(salon).first();
      if (!s || s.jeton !== await empreinte(jeton)) return rep({ erreur: "Code de connexion refusé" }, 403);

      if (envoi.length > MAX_ENVOI || envoi.some(x => !x || typeof x.id !== "string" || !x.id || x.id.length > 80 || typeof x.b !== "string"))
        return rep({ erreur: "Envoi incorrect" }, 400);
      if (envoi.length) await env.DB.prepare(
        `INSERT INTO rangs (salon, id, b, n)
         SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.b'),
                (SELECT COALESCE(MAX(n), 0) FROM rangs WHERE salon = ?1) + key + 1
         FROM json_each(?2) WHERE true
         ON CONFLICT (salon, id) DO UPDATE SET b = excluded.b, n = excluded.n`
      ).bind(salon, JSON.stringify(envoi)).run();

      const { results } = await env.DB.prepare("SELECT n, id, b FROM rangs WHERE salon = ?1 AND n > ?2 ORDER BY n LIMIT ?3")
        .bind(salon, depuis, PAGE + 1).all();
      return rep({ rangs: results.slice(0, PAGE), fin: results.length <= PAGE });
    } catch (e) { console.error(e); return rep({ erreur: "Le cahier en ligne ne répond pas" }, 500); }
  }
};
