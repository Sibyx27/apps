// SIBYX — les applis de salon sur app.sibyxdigital.com
//  1. sert les pages des salons ;
//  2. garde le « cahier en ligne » : des boîtes fermées à clé par les appareils, illisibles ici ;
//  3. fait passer les notes des téléphones de coiffeurs (fermées à clé aussi) ;
//  4. montre au public une seule chose : combien de personnes attendent.
const SITE = "https://app.sibyxdigital.com";
const SOURCE = "https://sibyx27.github.io/apps/";
const SALONS = { demo: "demo-2027", balila: "balila-app" };                 // adresse publique -> dossier
const FICHIER = /^(?:polices\/)?[a-z0-9.-]{1,80}\.(?:html|js|png|woff2|webmanifest)$/;
const PAGE = 200, MAX_ENVOI = 250, MAX_CORPS = 1500000, MAX_ATTENTE_TEL = 1500, DEMOS = 40, JOUR = 86400000;
const SUR = {
  "strict-transport-security": "max-age=31536000", "x-content-type-options": "nosniff", "x-frame-options": "DENY",
  "referrer-policy": "no-referrer", "cross-origin-opener-policy": "same-origin", "cross-origin-resource-policy": "same-origin",
  "permissions-policy": "camera=(self), geolocation=(), microphone=(), payment=(), usb=()", "x-robots-tag": "noindex"
};
const hex = u => [...u].map(x => x.toString(16).padStart(2, "0")).join("");
const empreinte = async t => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t))));
const alea = n => hex(crypto.getRandomValues(new Uint8Array(n)));
const rep = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...SUR, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
class Refus extends Error { constructor(m, s = 400) { super(m); this.s = s; } }
const txt = (v, n) => typeof v === "string" && v.length > 0 && v.length <= n;
const HEX = /^[0-9a-f]{64}$/;

async function salonOk(env, d) {
  if (!txt(d.salon, 60) || !txt(d.jeton, 200)) throw new Refus("Demande incomplète");
  const s = await env.DB.prepare("SELECT jeton, fin FROM salons WHERE salon = ?1").bind(d.salon).first();
  if (!s || s.jeton !== await empreinte(d.jeton) || (s.fin && s.fin < Date.now())) throw new Refus("Code de connexion refusé", 403);
}
async function telOk(env, d) {
  if (!txt(d.salon, 60) || !txt(d.tel, 40) || !txt(d.jeton, 200)) throw new Refus("Demande incomplète");
  const r = await env.DB.prepare("SELECT t.jeton, t.etat, s.fin FROM tels t JOIN salons s ON s.salon = t.salon WHERE t.salon = ?1 AND t.tel = ?2").bind(d.salon, d.tel).first();
  if (!r || !r.jeton || r.jeton !== await empreinte(d.jeton) || (r.fin && r.fin < Date.now())) throw new Refus("Téléphone non relié", 403);
  return r;
}

async function porteOk(env, d) {
  if (!txt(d.salon, 60) || !txt(d.clef, 200)) throw new Refus("Demande incomplète");
  const r = await env.DB.prepare("SELECT p.clef, p.b, p.exp, s.fin FROM portes p JOIN salons s ON s.salon = p.salon WHERE p.salon = ?1").bind(d.salon).first();
  if (!r || r.clef !== await empreinte(d.clef) || r.exp < Date.now() || (r.fin && r.fin < Date.now())) throw new Refus("Ce code n'est plus valable. Scanne celui affiché au salon aujourd'hui.", 403);
  return r;
}

// Seuls les services d'alerte officiels des téléphones sont permis
const POUSSE = /^(?:fcm\.googleapis\.com|(?:[a-z0-9-]+\.)*push\.apple\.com|updates\.push\.services\.mozilla\.com|(?:[a-z0-9-]+\.)*notify\.windows\.com)$/;
const u64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function badge(env, aud) {
  const t = o => u64(new TextEncoder().encode(JSON.stringify(o)));
  const tete = t({ typ: "JWT", alg: "ES256" }) + "." + t({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: "mailto:contact@sibyxdigital.com" });
  const k = await crypto.subtle.importKey("jwk", JSON.parse(env.VAPID_PRIV), { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  return tete + "." + u64(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, k, new TextEncoder().encode(tete)));
}

const API = {
  // Cahier du salon (tablette et téléphone du gérant)
  async sync(d, env) {
    await salonOk(env, d);
    const { salon, envoi, depuis } = d;
    if (!Array.isArray(envoi) || !Number.isSafeInteger(depuis) || depuis < 0) throw new Refus("Demande incomplète");
    if (envoi.length > MAX_ENVOI || envoi.some(x => !x || !txt(x.id, 80) || typeof x.b !== "string")) throw new Refus("Envoi incorrect");
    if (envoi.length) await env.DB.prepare(
      `INSERT INTO rangs (salon, id, b, n)
       SELECT ?1, json_extract(value, '$.id'), json_extract(value, '$.b'), (SELECT COALESCE(MAX(n), 0) FROM rangs WHERE salon = ?1) + key + 1
       FROM json_each(?2) WHERE true
       ON CONFLICT (salon, id) DO UPDATE SET b = excluded.b, n = excluded.n`).bind(salon, JSON.stringify(envoi)).run();
    const { results } = await env.DB.prepare("SELECT n, id, b FROM rangs WHERE salon = ?1 AND n > ?2 ORDER BY n LIMIT ?3").bind(salon, depuis, PAGE + 1).all();
    return { rangs: results.slice(0, PAGE), fin: results.length <= PAGE };
  },
  // Le salon range ce qui est lu, met à jour l'écran des téléphones, crée ou coupe un téléphone, publie l'attente
  async salon(d, env) {
    await salonOk(env, d);
    const q = [], s = d.salon, L = (x, n) => { if (x === undefined) return []; if (!Array.isArray(x) || x.length > n) throw new Refus("Envoi incorrect"); return x; };
    for (const x of L(d.relie, 20)) { if (!txt(x.tel, 40) || !HEX.test(x.clef1 || x.jeton || "")) throw new Refus("Envoi incorrect");
      // relié avec le code du jour : la tablette a déjà vérifié le code du coiffeur, le téléphone est prêt tout de suite
      if (x.jeton) { q.push(env.DB.prepare("INSERT INTO tels (salon, tel, jeton) VALUES (?1, ?2, ?3) ON CONFLICT (salon, tel) DO NOTHING").bind(s, x.tel, x.jeton)); continue; }
      q.push(env.DB.prepare("INSERT INTO tels (salon, tel, clef1, exp) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (salon, tel) DO NOTHING").bind(s, x.tel, x.clef1, Date.now() + JOUR)); }
    for (const x of L(d.coupe, 50)) { if (!txt(x, 40)) throw new Refus("Envoi incorrect"); q.push(env.DB.prepare("DELETE FROM tels WHERE salon = ?1 AND tel = ?2").bind(s, x)); }
    for (const x of L(d.etats, 60)) { if (!txt(x.tel, 40) || !txt(x.b, 300000)) throw new Refus("Envoi incorrect"); q.push(env.DB.prepare("UPDATE tels SET etat = ?3 WHERE salon = ?1 AND tel = ?2").bind(s, x.tel, x.b)); }
    const fait = L(d.fait, 500); if (fait.some(x => !Array.isArray(x) || !txt(x[0], 40) || !txt(x[1], 80))) throw new Refus("Envoi incorrect");
    if (fait.length) q.push(env.DB.prepare("DELETE FROM boites WHERE salon = ?1 AND (tel, id) IN (SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?2))").bind(s, JSON.stringify(fait)));
    if (d.attente === null) q.push(env.DB.prepare("DELETE FROM attente WHERE salon = ?1").bind(s));
    else if (d.attente) { const a = d.attente, e = (v, m) => Number.isSafeInteger(v) && v >= 0 && v <= m, h = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v || "") ? v : "", c = v => /^#[0-9a-f]{6}$/i.test(v || "") ? v : "";
      if (!txt(a.nom, 80) || !e(a.n, 500) || !e(a.min, 3000)) throw new Refus("Envoi incorrect");
      q.push(env.DB.prepare("INSERT INTO attente (salon, d, t) VALUES (?1, ?2, ?3) ON CONFLICT (salon) DO UPDATE SET d = excluded.d, t = excluded.t")
        .bind(s, JSON.stringify({ nom: a.nom, n: a.n, min: a.min, o: h(a.o), f: h(a.f), tel: /^\d{8}$/.test(a.tel || "") ? a.tel : "", bg: c(a.bg), ink: c(a.ink), acc: c(a.acc) }), Date.now())); }
    if (d.porte) { const p = d.porte; if (!HEX.test(p.clef || "") || !txt(p.b, 200000)) throw new Refus("Envoi incorrect");
      q.push(env.DB.prepare("INSERT INTO portes (salon, clef, b, exp) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (salon) DO UPDATE SET clef = excluded.clef, b = excluded.b, exp = excluded.exp").bind(s, p.clef, p.b, Date.now() + JOUR),
        env.DB.prepare("DELETE FROM demandes WHERE salon = ?1 AND t < ?2").bind(s, Date.now() - JOUR)); }
    for (const x of L(d.reponses, 60)) { if (!txt(x.id, 40) || !txt(x.b, 2000)) throw new Refus("Envoi incorrect"); q.push(env.DB.prepare("UPDATE demandes SET rep = ?3 WHERE salon = ?1 AND id = ?2").bind(s, x.id, x.b)); }
    if (q.length) await env.DB.batch(q);
    const [b, t, dm, mx] = await env.DB.batch([
      env.DB.prepare("SELECT tel, id, b FROM boites WHERE salon = ?1 ORDER BY t LIMIT 200").bind(s),
      env.DB.prepare("SELECT tel, vu, jeton IS NOT NULL AS ok FROM tels WHERE salon = ?1").bind(s),
      env.DB.prepare("SELECT id, b FROM demandes WHERE salon = ?1 AND rep IS NULL ORDER BY t LIMIT 30").bind(s),
      env.DB.prepare("SELECT COALESCE(MAX(n), 0) n FROM rangs WHERE salon = ?1").bind(s)]);
    return { boites: b.results, tels: t.results, demandes: dm.results, n: mx.results[0].n };
  },
  // Première ouverture du lien par le coiffeur : le lien s'éteint, le téléphone reçoit sa propre clé
  async activer(d, env) {
    // Le téléphone choisit sa clé et peut redemander si le réseau coupe : le même téléphone est accepté, un autre non.
    if (!txt(d.salon, 60) || !txt(d.tel, 40) || !txt(d.clef1, 200) || !txt(d.jeton, 200) || d.jeton.length < 40) throw new Refus("Demande incomplète");
    const j = await empreinte(d.jeton), now = Date.now();
    const r = await env.DB.prepare("UPDATE tels SET jeton = ?4, clef1 = NULL, vu = ?5 WHERE salon = ?1 AND tel = ?2 AND clef1 = ?3 AND exp > ?5").bind(d.salon, d.tel, await empreinte(d.clef1), j, now).run();
    if (!r.meta.changes && await env.DB.prepare("SELECT jeton FROM tels WHERE salon = ?1 AND tel = ?2").bind(d.salon, d.tel).first("jeton") !== j)
      throw new Refus("Ce lien a déjà servi ou il est trop vieux. Demande un nouveau lien au gérant.", 403);
    return { ok: true };
  },
  // Code du jour : donne la liste des prénoms (fermée à clé) à celui qui a scanné le code affiché au salon
  async porte(d, env) { return { b: (await porteOk(env, d)).b }; },
  // Un coiffeur demande à relier son téléphone ; la tablette vérifie son code à 4 chiffres et répond
  async demande(d, env) {
    await porteOk(env, d);
    if (!txt(d.id, 40) || d.id.length < 20 || !txt(d.b, 3000)) throw new Refus("Demande incomplète");
    const r = await env.DB.prepare("SELECT rep FROM demandes WHERE salon = ?1 AND id = ?2").bind(d.salon, d.id).first();
    if (r) return { rep: r.rep };
    if (await env.DB.prepare("SELECT COUNT(*) n FROM demandes WHERE salon = ?1 AND t > ?2").bind(d.salon, Date.now() - 3600000).first("n") >= 60) throw new Refus("Trop de demandes. Réessaie dans une heure.", 429);
    await env.DB.prepare("INSERT INTO demandes (salon, id, b, t) VALUES (?1, ?2, ?3, ?4) ON CONFLICT DO NOTHING").bind(d.salon, d.id, d.b, Date.now()).run();
    return { rep: null };
  },
  async tel(d, env) {
    const r = await telOk(env, d), e = d.envoi;
    if (!Array.isArray(e) || e.length > 50 || e.some(x => !x || !txt(x.id, 80) || !txt(x.b, 6000))) throw new Refus("Envoi incorrect");
    const q = [];
    if (e.length) {
      const n = await env.DB.prepare("SELECT COUNT(*) n FROM boites WHERE salon = ?1 AND tel = ?2").bind(d.salon, d.tel).first("n");
      if (n > MAX_ATTENTE_TEL) throw new Refus("Trop de notes en attente : ouvre l'appli sur la tablette du salon", 429);
      q.push(env.DB.prepare("INSERT INTO boites (salon, tel, id, b, t) SELECT ?1, ?2, json_extract(value, '$.id'), json_extract(value, '$.b'), ?4 + key FROM json_each(?3) WHERE true ON CONFLICT DO NOTHING").bind(d.salon, d.tel, JSON.stringify(e), Date.now()));
    }
    q.push(env.DB.prepare("UPDATE tels SET vu = ?3 WHERE salon = ?1 AND tel = ?2 AND COALESCE(vu, 0) < ?3 - 60000").bind(d.salon, d.tel, Date.now()));
    await env.DB.batch(q);
    return { etat: r.etat };
  },
  // Relier le téléphone du gérant : un colis fermé à clé, qui s'ouvre une seule fois, pendant 10 minutes
  async colis(d, env) {
    await salonOk(env, d);
    if (!HEX.test(d.id || "") || !txt(d.b, 4000)) throw new Refus("Envoi incorrect");
    await env.DB.batch([env.DB.prepare("DELETE FROM colis WHERE exp < ?1 OR salon = ?2").bind(Date.now(), d.salon),
      env.DB.prepare("INSERT INTO colis (id, salon, b, exp) VALUES (?1, ?2, ?3, ?4)").bind(d.id, d.salon, d.b, Date.now() + 600000)]);
    return { ok: true };
  },
  async ouvrir(d, env) {
    if (!txt(d.c, 100)) throw new Refus("Demande incomplète");
    const r = await env.DB.prepare("DELETE FROM colis WHERE id = ?1 AND exp > ?2 RETURNING b").bind(await empreinte(d.c), Date.now()).first();
    if (!r) throw new Refus("Ce code a déjà servi ou il est trop vieux. Affiche un nouveau code sur la tablette.", 403);
    return r;
  },
  // Alertes sur le téléphone du gérant. Le message arrive déjà fermé à clé pour SON téléphone : ce service le transmet sans pouvoir le lire.
  async vapid(d, env) { return { k: env.VAPID_PUB }; },
  async pousser(d, env) {
    if (d.tel) await telOk(env, d); else await salonOk(env, d);
    if (!Array.isArray(d.m) || d.m.length > 12) throw new Refus("Envoi incorrect");
    const res = await Promise.all(d.m.map(async x => {
      let u; try { u = new URL(x.e); } catch { return 0; }
      if (u.protocol !== "https:" || u.port || !POUSSE.test(u.hostname) || !txt(x.b, 5600)) return 0;
      const corps = Uint8Array.from(atob(x.b), c => c.charCodeAt(0));
      try { return (await fetch(u, { method: "POST", redirect: "manual", body: corps, headers: { "content-type": "application/octet-stream", "content-encoding": "aes128gcm", ttl: "43200", urgency: "high", authorization: `vapid t=${await badge(env, u.origin)}, k=${env.VAPID_PUB}` } })).status; } catch { return 0; }
    }));
    return { res };
  },
  async attente(d, env) {
    if (!txt(d.salon, 60)) throw new Refus("Demande incomplète");
    const r = await env.DB.prepare("SELECT a.d, a.t FROM attente a JOIN salons s ON s.salon = a.salon WHERE a.salon = ?1 AND (s.fin IS NULL OR s.fin > ?2)").bind(d.salon, Date.now()).first();
    return r ? { ...JSON.parse(r.d), t: r.t, h: Date.now() } : { vide: true };
  },
  // Salon d'essai jetable pour les démonstrations : effacé après 3 jours
  async essai(d, env) {
    const now = Date.now(), vieux = "(SELECT salon FROM salons WHERE fin IS NOT NULL AND fin < ?1)";
    await env.DB.batch(["rangs", "tels", "boites", "attente", "portes", "demandes", "colis"].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE salon IN ${vieux}`).bind(now)));
    await env.DB.prepare("DELETE FROM salons WHERE fin IS NOT NULL AND fin < ?1").bind(now).run();
    if (await env.DB.prepare("SELECT COUNT(*) n FROM salons WHERE fin IS NOT NULL").first("n") >= DEMOS) throw new Refus("Trop d'essais en cours. Réessaie demain.", 429);
    const salon = "demo-" + alea(5), jeton = alea(24);
    await env.DB.prepare("INSERT INTO salons (salon, jeton, fin) VALUES (?1, ?2, ?3)").bind(salon, await empreinte(jeton), now + 3 * JOUR).run();
    return { salon, jeton };
  }
};

async function api(nom, req, env) {
  if (req.method !== "POST" || !Object.hasOwn(API, nom)) return rep({ erreur: "Adresse inconnue" }, 404);
  const o = req.headers.get("origin");
  if (o !== (env.ORIGINE || SITE)) return rep({ erreur: "Origine refusée" }, 403);
  const ip = req.headers.get("cf-connecting-ip") || "local";
  const lim = nom === "essai" ? env.LIM_ESSAI : nom === "activer" || nom === "ouvrir" ? env.LIM_CLEF : env.LIM;
  if (lim && !(await lim.limit({ key: nom + ip })).success) return rep({ erreur: "Trop de demandes. Attends une minute." }, 429);
  try {
    if (+(req.headers.get("content-length") || 0) > MAX_CORPS) throw new Refus("Envoi trop gros", 413);
    const t = await req.text(); if (t.length > MAX_CORPS) throw new Refus("Envoi trop gros", 413);
    let d; try { d = JSON.parse(t); } catch { throw new Refus("Demande illisible"); }
    if (!d || typeof d !== "object" || Array.isArray(d)) throw new Refus("Demande illisible");
    return rep(await API[nom](d, env));
  } catch (e) {
    if (e instanceof Refus) return rep({ erreur: e.message }, e.s);
    console.error(e); return rep({ erreur: "Le cahier en ligne ne répond pas" }, 500);
  }
}

export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname;
    if (p.startsWith("/api/")) return api(p.slice(5), req, env);
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Non", { status: 405, headers: SUR });
    let m = p.match(/^\/attente\/([a-z0-9-]{1,60})$/), f;
    if (m) f = "demo-2027/attente.html";
    else {
      m = p.match(/^\/([a-z0-9-]+)(?:\/(.*))?$/);
      if (!m || !Object.hasOwn(SALONS, m[1])) return new Response("Page introuvable. Demande le bon lien à SIBYX.", { status: 404, headers: { ...SUR, "content-type": "text/plain; charset=utf-8" } });
      if (m[2] === undefined) return new Response(null, { status: 301, headers: { ...SUR, location: `/${m[1]}/` } });
      if (m[2] && !FICHIER.test(m[2])) return new Response("Page introuvable", { status: 404, headers: SUR });
      f = SALONS[m[1]] + "/" + (m[2] || "index.html");
    }
    const r = await fetch((env.SOURCE || SOURCE) + f, { cf: { cacheEverything: true, cacheTtl: f.endsWith("woff2") || f.endsWith("png") ? 86400 : 60 } });
    const h = new Headers(SUR);
    for (const k of ["content-type", "etag"]) if (r.headers.get(k)) h.set(k, r.headers.get(k));
    h.set("cache-control", f.endsWith("woff2") ? "public, max-age=2592000" : "no-cache");
    return new Response(req.method === "HEAD" ? null : r.body, { status: r.status, headers: h });
  }
};
