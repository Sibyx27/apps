# Vue à distance des salons

Le gérant voit son salon depuis son téléphone. La tablette ferme chaque donnée à clé avec la phrase secrète du gérant, puis l'envoie ici. SIBYX range les données mais ne peut pas les lire.

## Installer chez Cloudflare (une seule fois)

1. **Créer la base.** Menu « Storage & Databases » → « D1 » → créer `sibyx-distance`. Dans « Console », coller le contenu de `base.sql`, une ligne à la fois.
2. **Créer le programme.** Menu « Workers » → créer un Worker nommé `sibyx-distance` → « Edit code » → coller `worker.js` → « Deploy ».
3. **Relier les deux.** Dans le Worker : « Bindings » → ajouter une base D1. Nom de variable : `DB` (en majuscules). Base : `sibyx-distance`.
4. **Vérifier.** Ouvrir l'adresse du Worker : elle doit afficher « Adresse inconnue ». C'est normal, seules les applis savent lui parler.

## Donner l'accès à un salon

1. Lancer `node creer-code.mjs https://sibyx-distance.sibyx.workers.dev thiam` (ou `balila`).
2. Coller la première ligne affichée dans la console de la base D1.
3. Donner la deuxième ligne au gérant : c'est son **code de connexion**. Ne jamais la mettre sur GitHub.

Relancer la commande crée un nouveau code et bloque l'ancien (téléphone perdu, par exemple).

## Reprendre les anciennes données (sur la tablette du salon)

1. Dans l'ancienne appli, faire la « Sauvegarde du jour ». Garder le fichier et son mot de passe.
2. Ouvrir la nouvelle adresse **dans le même navigateur** que l'ancienne appli. Les ventes, dépenses, clients, visites et rendez-vous arrivent tout seuls.
3. Toucher « Gérant » : taper l'ancien code, puis choisir un nouveau code à 6 chiffres.
4. Comparer avec l'ancienne appli : le chiffre du jour et deux ou trois clients.
5. Dans « Équipe et pointage », changer les codes provisoires des coiffeurs.

Si rien n'arrive tout seul : Gérant (0000) → Sauvegarde → « Ancienne appli » → choisir le fichier de la « Sauvegarde du jour ».

L'ancienne appli n'est jamais modifiée. Une fois le salon passé sur la nouvelle, ne plus encaisser dans l'ancienne.

## Connecter les appareils du salon

1. **La tablette d'abord**, après la reprise. Gérant → Réglages → « Voir le salon à distance » : code de connexion, phrase secrète choisie par le gérant, « C'est la tablette du salon ».
2. **Le téléphone ensuite.** Même adresse, même code, même phrase, puis « C'est mon téléphone de gérant ».

La phrase secrète perdue ne peut pas être retrouvée, même par SIBYX.

## Adresses des applis

- https://sibyx27.github.io/apps/thiam-2027/
- https://sibyx27.github.io/apps/balila-2027/

Les anciennes applis (`coiffure`, `yp-barber`, `bbs`, `bbs2`) ne changent pas.
