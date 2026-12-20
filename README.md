# Golf planning tool : plan de parcours

Carnet de parcours de golf sur photo aérienne, en web app installable sur téléphone.
Tu traces chaque trou (du départ au green, ou en remontant depuis le green) et l'app donne, pour chaque coup :

- la distance et le dénivelé, puis la **distance jouée** corrigée de la pente ;
- le **club conseillé** depuis ton sac, modifiable ;
- ta **zone de dispersion** (gauche, droite, court, long) et les obstacles qu'elle touche ;
- les obstacles sur la ligne (« porter 148 m »), l'entrée et le fond du green ;
- la pente du sol là où la balle arrive (montée, descente, balle au-dessus ou sous les pieds).

Trois calques aident à lire le terrain : **Relief** (ombrage + courbes de niveau), **Pentes** (flèches de descente) et **Arcs clubs** (jusqu'où porte chaque club, dénivelé compris).

Tout fonctionne **sans serveur** : le sac et les plans restent dans le navigateur. Un parcours peut être téléchargé pour le **hors-ligne**, et « Ma position » affiche la distance GPS au green.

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
