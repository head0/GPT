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
- `courses.json > osm` : nombre de contours connus par parcours. Un parcours est « dessiné » quand ses greens (OpenStreetMap + tracés) couvrent au moins 80 % des trous (`isDrawn`) ; il s'ouvre alors en vue dessin.

## Tracés faits à la main

- `site/traces.json` : `{courses: {<clé>: {updated, green: [{id, c}], fairway, bunker, water, tee, tree, pr, py, ob: [{id, c}], holes: {<trou>: {pts}}, tees: {<trou>: {y: [lat, lon], w: [lat, lon]}}, hide: [<clé de contour OSM masqué>]}}}`. C'est la copie partagée, déposée à la main dans le dépôt par Hugo (lui seul dessine).
- `localStorage` clé `gp2-draw` : la copie de travail de l'appareil, même forme plus `base` et `dirty`. `initDraw` ne remplace la copie de l'appareil par celle du dépôt que si elle est plus récente et qu'il n'y a rien de non exporté.
- `rebuildFeat` fusionne OpenStreetMap et tracés dans `feat` ; tout le reste (obstacles sur la ligne, dispersion, carnet, vue dessin) lit `feat` sans distinguer la source.
- Un contour OpenStreetMap faux se **masque** dans l'app (Gomme en mode Dessiner) : sa clé (`okey` = type, premier point, nombre de points) va dans `hide` des tracés, et `rebuildFeat` le range dans `feat.hidden`. Le fichier `osm.json` n'est jamais modifié. La correction durable reste de corriger OpenStreetMap puis de relancer `tools/add_course.py` (la clé change, le contour revient).

## Modèle de calcul (dans `app.js`)

- Distance : approximation plane locale (`local`, `dist`), largement assez précise à l'échelle d'un trou.
- Distance jouée = distance + dénivelé × `kOf(club)`, avec `kOf = 1 / tan(angle de chute)`. Un bois qui tombe à plat est plus sensible à la pente qu'un wedge.
- Club conseillé : celui dont la distance (× ajustement du jour) est la plus proche de la distance jouée (`pickClub`).
- Chaque club a un total `d` (vol + roule) et un vol `cy` ; `cyOf` estime le vol quand il n'est pas saisi. Le total choisit le club, le vol sert aux obstacles à survoler (`scanTxt`).
- Dispersion : quatre demi-axes par club (`l`, `r`, `s`, `g` = gauche, droite, court, long), dessinés en « ellipse » asymétrique (`dispPoly`).
- Les distances par défaut du sac (`BAG0`) sont celles de Hugo ; `e: 1` marque une distance estimée à confirmer.

## Plan proposé (`proposePlan`, dans `app.js`)

Hugo a choisi : l'app propose, il corrige (les points du plan se déplacent sur la carte).

**Dispersion coupée par défaut** (`DISP()`, case « Tenir compte de ma dispersion » de l'onglet Mon sac, `st.useDisp`). Hugo ne connaît pas encore la sienne : les chiffres du sac sont théoriques, et il ne veut pas que l'app tranche dessus. Tant que la case est décochée : pas de zones sur la carte ni dans les carnets, pas d'alerte de dispersion, pas de champs de dispersion dans le sac, cibles toujours sur la ligne du trou et au centre du green, et `spread` ne garde qu'une marge fixe (8 m de côté, 10 m en long). Le driver est sur « jamais » par défaut (`st.drv`) : en l'état il ne le joue pas. Résultat : bois 5 au départ, puis le club qui fait la distance, sauf obstacle ou pente à l'arrivée. Ne pas réactiver la dispersion ni le driver d'office.

Le principe complet (dispersion activée), à garder explicable en mots :

- Pour chaque coup, on essaie chaque club et plusieurs visées (sur la ligne du trou, 8 ou 16 m à gauche ou à droite pour le départ). La cible d'un club est le point de la ligne du trou qu'il atteint, dénivelé compris (`target`).
- `spread` pose la dispersion du club sur la cible et répartit les balles par terrain (`whereIs`) : fairway, green, rough (à 20 m d'un fairway), rough épais (40 m), loin, bunker, arbres, pénalité, hors-limites. Les lignes de piquets se lisent par parité depuis le point de frappe.
- Coûts en fractions de coup : `PEN` pour un coup de placement, `AFTER` pour une attaque de green (coups restants selon où l'on finit), plus `FARG` par mètre d'attaque, un malus de pente à l'arrivée (`lieOf`) et un malus sans vue sur le green (`sees`).
- `best` cherche l'enchaînement le moins cher : un ou deux placements puis l'attaque (`maxLay`). Le driver ne se joue que du départ (`teeOnly`).
- Le premier coup suit des règles lisibles plutôt que des écarts de centièmes : à 0,05 coup près on garde le club le plus long hors driver ; le driver (réglage `st.drv`, « prudent » par défaut) ne sort que si sa dispersion reste sur fairway ou rough proche et s'il gagne au moins 0,1 coup. C'est la règle de jeu de Hugo (bois 5 = club sans question).
- L'app ne connaît que ce qui est tracé : un bois non tracé n'est que « loin du fairway ». Les coûts sont des ordres de grandeur, pas des statistiques mesurées.
- `avoidOf` sert au carnet pour tout plan, proposé ou posé à la main : le côté où un vrai danger pèse le plus (« éviter »), et le côté le moins cher (« rater plutôt »).
- `dScale` : un coup joué nettement sous la distance pleine du club disperse moins (petites approches).

## Carte et carnet

- Panneaux Leaflet : `base` (vue dessin, rendu canvas) sous `relief` (courbes, ombrage, flèches) sous les tracés et marqueurs.
- Fond de carte = mélange photo / dessin (`mixOf`, `applyBase`) : 0 = dessin seul (aucune tuile photo chargée), 1 = photo seule, entre les deux le panneau `base` devient translucide au-dessus de la photo. Un réglage par parcours (`st.mix`), un autre pour le mode Dessiner (`st.dmix`). Relief et pentes passent en encre sombre quand le dessin domine (`inkBase`).
- Relief et pentes sont volontairement discrets (Hugo a trouvé la première version « très violente pour les yeux ») : courbes vectorielles fines, ombrage léger, flèches d'une seule couleur. Ne pas remettre d'aplats sombres ni de contours épais.
- Carnet (`holeSvg`, `greenSvg`, `sceneSvg`) : SVG généré dans un repère tourné, green en haut (`frameOf`). Courbes par « marching squares » (`contours`), formes lissées (`smooth`). L'impression passe par `window.print()` et la feuille `@media print` de `index.html` : une page A4 par trou.
- Carnet vierge A6 (`a6Page`, `renderA6`, `syncBook`) : une page de poche 105 × 148 mm par trou, tirée du seul terrain (ligne du trou de `feat.holes`, relief, contours). Aucun club ni plan de jeu : Hugo trace d'abord, imprime le carnet vierge, prépare son plan, et le carnet avec plan viendra ensuite. Repère de la page : origine au départ, « le long » vers le green, « en travers » positif à droite. Les tuiles photo sont posées dans le SVG par une transformation affine. Le format d'impression A6 est injecté par `syncBook` dans une feuille `#pgA6` placée en fin de `<body>` (la feuille principale est dans le corps de page : une règle `@page` mise dans `<head>` serait écrasée).
- Carnet + plan A6 (`st.book === "a6p"`) : deux pages par trou, la carte vierge puis la page plan (`a6Page(h, false, plan)`) : fond dessin, trajet, et par coup le club, la distance, la distance jouée si le dénivelé compte, ce qu'il reste jusqu'au green et les obstacles à franchir (distances depuis le point de frappe). Pas de visée chiffrée par rapport à la ligne du trou : Hugo l'a jugée inutile, cette ligne n'existe pas sur le terrain. Zone de dispersion, « éviter » et « rater plutôt » seulement si la dispersion est activée. Notes du trou en bas. Un trou sans plan n'a que sa carte.
- Départs par couleur (`TEE`, outils `ty` et `tw`) : un point par trou et par couleur, posé d'un toucher en mode Dessiner. La ligne du trou donne le chemin ; dans le carnet A6, le départ choisi (`st.tee`) remplace le premier point de la ligne. Sans départ posé, la page part du début de la ligne et le dit.
- La colonne des calques se replie (`#lMin`, `st.layMin`) et, sur grand écran, le panneau de droite se masque (`#lPan`, `st.panOff`, classe `full` sur `main`) pour laisser toute la place à la carte en mode Dessiner. La règle est limitée à l'écran : à l'impression le panneau reste présent, sinon le carnet sortirait vide.
- Contours ouverts (`endStroke`, `closeShape`, `closeAll`) : un contour tracé porte `open: true` tant que le trait n'est pas revenu à moins de 24 px de son point de départ. Lever le stylet ne ferme rien ; un trait qui démarre à moins de 60 px de la fin (point orange) prolonge le contour, un trait commencé ailleurs le ferme et en ouvre un autre. « Fermer le contour » et l'export ferment ce qui reste ouvert. `rebuildFeat` ignore les contours ouverts. Raison : sur l'iPad, le contour se fermait tout seul par une corde dès que le trait s'interrompait.
- Lissage des contours (`smoothC`) : chaque contour fermé est lissé à la fin du trait (rééchantillonnage au mètre, moyenne glissante dont la largeur suit le zoom — 24 px d'écran, entre 3 et 40 m —, allègement). « Lisser mes tracés » repasse sur les contours existants. La ligne du trou n'est pas lissée.
- Ligne déduite (`rebuildFeat`, source `auto`) : un trou qui a ses départs mais pas de ligne tracée reçoit une ligne droite du départ au green le plus proche dans la direction blanc → jaune. Elle est fausse sur un dogleg : la ligne tracée à la main la remplace.
- Sens de la ligne du trou (`rebuildFeat`) : remise dans le sens départ → green, même tracée depuis le green (le bout le plus proche du départ posé devient le début ; sans départ, le bout posé sur un green devient la fin). Un départ à plus de `TEEMAX` (80 m) des deux bouts est tenu pour étranger au trou, posé avec le mauvais trou sélectionné : il ne sert ni au sens ni au carnet, et la page le signale (« départs loin de la ligne : à vérifier »).
- Zones à pénalité (`pr` rouge, `py` jaune) : des contours fermés comme les autres, donc dans `KINDS` (tracé, lissage, gomme, export communs). Elles n'existent que dans les tracés, pas dans `osm.json`. Dans le carnet, une eau dont le centre tombe dans une zone ne porte plus ses distances : c'est la zone qui les porte.
- Lignes de piquets (`LIN`, `linOf`) : hors-limites (blanche), ligne rouge et ligne jaune. Des **lignes**, pas des contours, rangées ensemble (`draw.ob`, `feat.ob`, champ `k` absent / `"r"` / `"y"`), parce que sur le terrain ce sont des lignes de piquets et qu'on ne connaît pas le fond de la zone. Un trait qui démarre à moins de 60 px du bout d'une ligne de même couleur la prolonge. Une ligne ne dit pas de quel côté on est dehors : `dispHaz` suppose le coup joué depuis l'intérieur et compte les traversées (impair = dehors).
- Carnet A6, zones et lignes : deux lectures. Ce que la ligne du trou **franchit** (`cuts`) donne entrée et sortie comme un obstacle (`haz`, « rouge à franchir ») ; ce qui **longe** le trou (`along`, `lat`) donne le côté, l'étendue depuis le départ et l'écart minimal à la ligne du trou (« OB à droite 60→green · 22 m »). Une zone qui traverse est découpée : chaque côté a sa ligne.
- Arbres tracés à la main (`loneTree`) : dessinés par-dessus le fairway. Moins de 30 m (`soloTree`) : vert franc, rayon minimal de 1 mm dans le carnet, distance depuis le départ. Plus grand, c'est un massif : aplat léger pour ne pas boucher la photo. Les bois d'OpenStreetMap restent sous le fairway (leurs contours débordent souvent).
- Mode Dessiner plein écran (`body.drawing`, posé par `render`) : la carte passe en `position: fixed` sur tout l'écran ; en-tête, onglets, panneau et barres du bas sont masqués ; les outils flottent en colonne à gauche (`#tools`) et les actions en haut (`.drow` : Terminer, trou précédent / suivant, Annuler, Fermer, Lisser, Exporter cerclé d'orange s'il reste du non exporté). L'aide s'efface après 7 s et revient au changement d'outil. Raison : sur l'iPad, dans Firefox, il ne restait presque rien pour dessiner. Règles limitées à l'écran, pour la même raison que le panneau : l'impression doit garder le carnet.
- Import (onglet Mon sac) : accepte l'export complet et aussi le fichier « Exporter les tracés » (`plan-de-parcours-traces`), pour passer ses tracés d'un navigateur à l'app installée, dont le stockage est séparé.
- Mode Dessiner : événements `pointer*` en phase de capture sur le conteneur de la carte. Un stylet vu une fois (`penSeen`) réserve le dessin au stylet et laisse les doigts à la carte.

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
- Sur téléphone, un trou orienté est-ouest tient en largeur à un zoom faible (15 à 16) : les calques relief et pentes doivent rester visibles dès le zoom 15.
- Ne pas nommer `<header>` un bloc à l'intérieur de la page : la règle CSS de l'en-tête s'y appliquerait (le carnet utilise `.hh`).
- Wallonie : le relief n'est servi que point par point (0,5 s par point). Ne pas relancer `BE_DEM=1` sur un parcours entier.
