# Golf planning tool : plan de parcours

Carnet de parcours de golf sur photo aérienne, en web app installable sur téléphone.
Tu traces chaque trou (du départ au green, ou en remontant depuis le green) et l'app donne, pour chaque coup :

- la distance et le dénivelé, puis la **distance jouée** corrigée de la pente ;
- le **club conseillé** depuis ton sac, modifiable ;
- ta **zone de dispersion** (gauche, droite, court, long) et les obstacles qu'elle touche ;
- les obstacles sur la ligne (« porter 148 m »), l'entrée et le fond du green ;
- la pente du sol là où la balle arrive (montée, descente, balle au-dessus ou sous les pieds).

Sur la carte :

- **Carnet vierge A6.** Onglet Carnet, bouton **Carnet vierge A6** : une page de poche par trou avec le plan, les distances au green et depuis le départ, l'entrée et la sortie des obstacles, le profil, le zoom green avec ses pentes et des lignes de notes. Rien n'y dépend du sac : c'est le support pour préparer son plan de jeu. Il faut une ligne de trou (OpenStreetMap ou outil « Ligne du trou »). Les outils « Départ jaune » et « Départ blanc » posent les départs, et le carnet se sort au choix depuis les jaunes ou les blancs.
- **Photo ou dessin.** Les parcours dont les greens sont tracés s'ouvrent en vue dessinée (fairways, greens, bunkers, eau, courbes de niveau). Le bouton **Photo** bascule sur la photo aérienne, et le curseur juste dessous dose le mélange : la photo se voit à travers le dessin, ce qui permet de contrôler un contour ou de lire un fairway caché par une ombre. Les autres parcours s'ouvrent en photo. En mode Dessiner, la **Gomme** masque aussi un contour OpenStreetMap faux, pour le redessiner par-dessus.
- **Relief** : courbes de niveau fines sur un ombrage léger. **Pentes** : petites flèches dans le sens de la descente. **Arcs clubs** : jusqu'où porte chaque club, dénivelé compris.
- **Ma position** : point GPS et distance au green.

Dans **Mon sac**, chaque club a un **total** (vol + roule), un **vol** (carry), une dispersion et un angle de chute. Le total sert à choisir le club, le vol à savoir si un obstacle est survolé.

L'onglet **Carnet** dessine chaque trou au propre, green en haut, avec les cercles de distance, le plan de jeu et un zoom sur le green (pentes, courbes tous les 25 cm). **Imprimer ou PDF** sort une page par trou.

Tout fonctionne **sans serveur** : le sac, les plans et les tracés restent dans le navigateur. Un parcours peut être téléchargé pour le **hors-ligne**.

## Dessiner un parcours

Quand OpenStreetMap ne connaît pas les contours d'un parcours, on les trace soi-même, idéalement sur iPad avec un stylet :

1. Mode **Dessiner**, puis un outil : Green, Fairway, Bunker, Eau, Départ, Arbres, Zone rouge, Zone jaune, Ligne rouge, Ligne jaune, Hors-limites ou Ligne du trou. Hors-limites et lignes de pénalité suivent les piquets et ne se ferment pas ; une zone est un contour fermé, à réserver aux pénalités dont on voit tout le tour (un fossé, une mare).
2. Faire le tour de la zone d'un seul trait. Le stylet dessine, les doigts déplacent la carte. Sans stylet, le doigt dessine et l'outil **Déplacer** rend la main à la carte.
3. **Gomme** pour retirer un tracé, **Annuler** pour revenir en arrière.
4. **Exporter les tracés** télécharge `traces.json`. Déposé dans le dossier `site/` du dépôt (GitHub > Add file > Upload files), il est publié avec le site et tous les appareils récupèrent les contours.

## Essayer en local

```bash
cd site
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

Il faut passer par un petit serveur web (et pas ouvrir `index.html` directement) : le hors-ligne et le GPS ne marchent qu'en `http://localhost` ou en HTTPS.

## Mettre en ligne (GitHub Pages)

1. Dans le dépôt : **Settings > Pages > Source = GitHub Actions**.
2. Chaque modification de `site/` sur `main` republie le site (`.github/workflows/pages.yml`).
3. Sur iPhone : ouvrir l'adresse dans Safari, **Partager > Sur l'écran d'accueil**. L'app s'ouvre alors en plein écran et garde ses données.

## Ajouter un parcours

Sans ordinateur : onglet **Actions > Ajouter un parcours > Run workflow**, avec le nom du parcours tel qu'il figure dans OpenStreetMap et le pays.

En ligne de commande :

```bash
pip install -r tools/requirements.txt
python3 tools/add_course.py --name "Golf de Reims" --country fr
```

Le script cherche le parcours dans OpenStreetMap, télécharge la photo aérienne et le relief, récupère greens, bunkers, eau et lignes de trou quand ils sont cartographiés, puis range le tout dans `site/c/<clé>/`. Détails et options dans l'en-tête de `tools/add_course.py`.

| Pays | Photo | Relief |
|---|---|---|
| France (`fr`) | IGN, orthophotos 20 cm | IGN LiDAR HD, lu tous les 2 m |
| Luxembourg (`lu`) | Géoportail, orthophoto la plus récente | LiDAR 2024 (grille 50 cm), lu tous les 2 m |
| Belgique, Wallonie (`be`) | SPW, orthophoto la plus récente | pas encore (voir `docs/SPEC.md`) |

Un parcours mal cartographié dans OpenStreetMap reste utilisable : seules manquent les alertes d'obstacles et la ligne de trou toute faite. Le plus durable est de compléter OpenStreetMap, puis de relancer le script.

## Organisation

```
site/            l'application (aucune étape de build : HTML + JS simples)
  app.js         toute la logique
  sw.js          hors-ligne (service worker)
  courses.json   liste des parcours
  c/<clé>/       données d'un parcours : tuiles photo, relief, obstacles
tools/           génération des données de parcours (Python)
docs/            feuille de route, formats, sources et licences
```

## Limites connues

- La distance jouée est un modèle simple : dénivelé × coefficient lié à l'angle de chute du club. Pas de vent, pas de température.
- En compétition, la distance corrigée de la pente et le conseil de club sont interdits pendant le tour (règle 4.3). Un mode compétition est prévu, pas encore fait.
- Les données restent sur l'appareil. Pour changer de téléphone : **Mon sac > Exporter**, puis **Importer**.

## Licence

- **Code** : sous la licence du fichier `LICENSE` à la racine du dépôt (à ajouter avant le passage en public).
- **Données de parcours** (`site/c/`) : elles gardent la licence de leur source, à citer. IGN en Licence Ouverte 2.0, Luxembourg en CC0, Wallonie en CC BY 4.0, OpenStreetMap en ODbL. Détail dans `docs/DATA.md`.
