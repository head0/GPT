# Contexte pour Claude Code

Projet personnel de Hugo : un carnet de parcours de golf (« yardage book ») en web app installable, hébergée sur GitHub Pages. Lis ce fichier avant de toucher au code, puis `docs/SPEC.md` pour la suite du travail.

## Ce que Hugo attend

- Il parle français, se tutoie, veut des réponses directes et qu'on lui dise quand une idée est mauvaise.
- Il aime comprendre : explique le pourquoi de chaque choix (dans les messages de commit, les commentaires utiles, les docs).
- Il n'est pas matheux : formule les modèles en mots, garde les formules pour le code.
- Fonctions de base solides plutôt que gadgets. Priorités : dispersion par club réglable avec valeurs par défaut, lecture du relief, hors-ligne.
- Il teste d'abord depuis son iPhone (Safari, app ajoutée à l'écran d'accueil), sur son Mac plus tard.

## Architecture, en bref

- **Aucun build.** `site/` est servi tel quel. JavaScript simple dans `site/app.js` (un seul bloc `{ ... }`, pas de modules), Leaflet embarqué dans `site/vendor/`, polices dans `site/fonts/`. Ne pas ajouter de framework ni de bundler sans raison forte.
- **Aucun serveur.** Sac et plans dans `localStorage` (clés `gp2-bag`, `gp2-plans`, `gp2-pref`). Toute évolution doit continuer à relire ces clés.
- **Interface en français**, pensée pour un écran de téléphone (cibles de 44 px, une colonne).
- **Hors-ligne** : `site/sw.js`. Application = réseau d'abord ; tuiles = cache d'abord ; autres données de parcours = cache puis mise à jour en fond. Si tu ajoutes un fichier à l'application, ajoute-le à `FILES` et incrémente `SHELL`.

## Données d'un parcours (`site/c/<clé>/`)

- `t/<z>/<x>/<y>.jpg` : tuiles photo en Web Mercator. `courses.json > tiles.size` vaut 1024 (anciens parcours) ou 2048 ; `z` du fichier = zoom de la carte − log2(size/256). `tiles.min` et `tiles.max` sont des zooms de carte.
- `dem.txt` : relief. Grille régulière en latitude/longitude décrite dans `courses.json > dem` (`s`, `w`, `dy`, `dx`, `nx`, `ny`, `zmin`, `step`). Valeurs en centimètres au-dessus de `zmin`, entiers 16 bits, **différence avec le voisin de gauche**, gzip, puis base64. 65535 = pas de donnée. Lignes du sud vers le nord. Décodage : `loadDem` dans `app.js`.
- `osm.json` : polygones `green`, `bunker`, `water`, `fairway`, `tee` (listes de `[lat, lon]`), `holes` (ligne de jeu par trou, avec `par`), `pins`.
- `files.json` : liste des fichiers pour le téléchargement hors-ligne (générée par `tools/build_index.py`).
- `dem` peut être `null` (Bois d'Arlon) : l'app affiche alors les distances à plat.

## Modèle de calcul (dans `app.js`)

- Distance : approximation plane locale (`local`, `dist`), largement assez précise à l'échelle d'un trou.
- Distance jouée = distance + dénivelé × `kOf(club)`, avec `kOf = 1 / tan(angle de chute)`. Un bois qui tombe à plat est plus sensible à la pente qu'un wedge.
- Club conseillé : celui dont la distance (× ajustement du jour) est la plus proche de la distance jouée (`pickClub`).
- Dispersion : quatre demi-axes par club (`l`, `r`, `s`, `g` = gauche, droite, court, long), dessinés en « ellipse » asymétrique (`dispPoly`).
- Les distances par défaut du sac (`BAG0`) sont celles de Hugo ; `e: 1` marque une distance estimée à confirmer.

## Vérifier un changement

```bash
cd site && python3 -m http.server 8000
```

Teste au minimum : tracer un trou dans les deux sens, changer un club, activer chaque calque, télécharger un parcours puis recharger hors ligne, exporter puis importer. Largeur de test : 390 px.

## Pièges déjà rencontrés

- Un double-tap (zoom) ne doit pas poser de point : les clics carte sont retardés de 240 ms.
- Les calques relief et pentes doivent garder un `zIndex` supérieur à la photo, sinon ils passent dessous au changement de parcours.
- `[hidden]{display:none!important}` est nécessaire : plusieurs blocs ont un `display` explicite.
- OpenStreetMap : `tools/add_course.py` découpe la zone en quatre quand l'API refuse une emprise trop dense.
- Le cache du relief (`/tmp/dem2_...`) ne vaut que pour exactement la même grille.
- Wallonie : le relief n'est servi que point par point (0,5 s par point). Ne pas relancer `BE_DEM=1` sur un parcours entier.
