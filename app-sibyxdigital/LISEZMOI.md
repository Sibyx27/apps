# app.sibyxdigital.com

Service Cloudflare `sibyx-salons` (base D1 `sibyx-salons`). Il est séparé de `sibyx-distance`, qui sert Thiam et Balila.

- `worker.js` : sert les pages des salons, garde les notes fermées à clé, montre l'attente au public.
- `base.sql` : les tables de la base.

Ajouter un salon : ajouter son nom dans `SALONS` (adresse -> dossier), puis créer son code de connexion avec `../vue-a-distance/creer-code.mjs https://app.sibyxdigital.com/api nom`. Ne jamais mettre un code de connexion dans ce dépôt.
