# Feuille de route

État au 20 décembre 2026 : la web app fonctionne (13 parcours), testée automatiquement dans Chrome à 390 px de large. **Jamais testée sur un vrai iPhone** : c'est la première chose à faire.

## 1. À valider sur iPhone avant tout

- Installation sur l'écran d'accueil, relance hors ligne.
- Téléchargement d'un parcours (8 à 20 Mo) et place réellement gardée par iOS.
- « Ma position » : autorisation, précision, tenue de la batterie écran allumé.
- Relief : `loadDem` utilise `DecompressionStream` (Safari 16.4 ou plus récent).
- Confort des cibles tactiles sur la carte (déplacer un point au doigt).

## 2. Suite logique, par ordre de valeur

### Fait en première version (20 décembre 2026), à éprouver sur iPad et iPhone

- **Éditeur de tracés** (mode Dessiner) : main levée au stylet, gomme, annuler, export `traces.json`.
- **Carnet vierge A6** dans l'app (plan, distances, obstacles, profil, zoom green, notes), avec ou sans fond photo. À suivre : le même carnet avec le plan de jeu (zones de chute, clubs, dispersion, zones à viser et à éviter), puis le format compétition (green au 1:480).
- **Hors-limites et zones à pénalité** tracés à la main (ligne blanche, zones rouge et jaune), repris dans la vue dessin, les deux carnets et les alertes du plan de jeu (ligne de jeu qui coupe un hors-limites, dispersion qui déborde). Arbres isolés visibles dans le carnet avec leur distance.
- **Vue dessin** sur la carte pour les parcours dont les greens sont connus, avec bascule Photo et curseur de transparence (photo visible à travers le dessin). Contours OpenStreetMap masquables à la gomme.
- **Carnet** : un dessin par trou, zoom sur le green, impression ou PDF une page par trou.
- **Vol et total** par club.

### À faire ensuite

1. **Retours d'usage de l'éditeur.** Ressenti du stylet, lissage trop ou pas assez fort, reprise d'un contour existant (déplacer des points plutôt que retracer), masquer un contour OpenStreetMap faux.
2. **Dépôt des tracés sans manipulation.** Aujourd'hui Hugo dépose `traces.json` à la main dans le dépôt. À étudier : une action GitHub qui reçoit le fichier, ou un envoi vers OpenStreetMap.
3. **Carte orientée dans le sens du trou.** Sur téléphone, un trou est-ouest est affiché petit. Leaflet ne sait pas tourner la carte ; le carnet le fait déjà. Piste : une vue « trou » fondée sur le rendu du carnet, interactive.
4. **Mode compétition.** Un interrupteur qui masque distance jouée, club conseillé, arcs et pentes pendant le tour (règle 4.3), en gardant distances brutes et repères.
5. **Vue green.** Relief plus fin autour des greens (1 m, voire 50 cm au Luxembourg), flèches de pente serrées, point haut et point bas.
6. **Départs.** Plusieurs repères de départ par trou (blancs, jaunes, rouges) au lieu d'un seul point.
7. **Aide au tracé.** Proposer automatiquement des contours à partir de la photo (les bunkers et l'eau se détachent bien, les greens moins), à corriger à la main dans l'éditeur. À ne tenter qu'une fois l'éditeur en place.
8. **Relief en Wallonie.** Traiter les dalles LiDAR 2021-2022 du SPW (fichiers LAZ par maille de 500 m, couche `RELIEF/LIDAR_MAILLES`) pour produire le `dem.txt` de Bois d'Arlon.
9. **Dispersions mesurées.** Importer un export de launch monitor ou de suivi de coups pour remplacer les valeurs par défaut.
10. **Synchronisation entre appareils.** Aujourd'hui : export/import manuel. Options à comparer : fichier dans iCloud Drive, ou petit service de stockage.
11. **Enrobage natif.** Seulement si la web app ne suffit pas (Apple Watch, App Store). Demande Xcode sur un Mac.

## 3. Décisions à prendre par Hugo

- Nom définitif du projet et du dépôt.
- Licence du code (MIT proposé) et moment où le dépôt devient public.
- Garder ou non ses propres distances comme sac par défaut dans une version publique.
- Taille du dépôt : environ 10 Mo de photos par parcours. Au-delà de quelques dizaines de parcours, sortir les tuiles du dépôt (stockage objet ou releases).

## 4. Qualité des données par parcours

| Parcours | Relief | Lignes de trou | Greens | Bunkers |
|---|---|---|---|---|
| Preisch | LiDAR HD 2 m | 0 | 2 | 38 |
| Miramas | LiDAR HD 2 m | 18 | 2 | 2 |
| Kikuoka | LiDAR 2024 2 m | 2 | 1 | 85 |
| Grand-Ducal | LiDAR 2024 2 m | 18 | 21 | 71 |
| Belenhaff | LiDAR 2024 2 m | 0 | 22 | 55 |
| Clervaux | LiDAR 2024 2 m | 18 | 25 | 36 |
| Longwy | LiDAR HD 2 m | 0 | 0 | 0 |
| Reims | LiDAR HD 2 m | 18 | 0 | 0 |
| Champagne | LiDAR HD 2 m | 2 | 0 | 0 |
| La Salette | LiDAR HD 2 m | 18 | 19 | 45 |
| Servanes | LiDAR HD 2 m | 18 | 18 | 32 |
| Les Baux (Manville) | LiDAR HD 2 m | 18 | 18 | 51 |
| Bois d'Arlon | aucun | 9 (Parkland) | 10 | 34 |

Comptes relevés dans OpenStreetMap le 20 décembre 2026 ; relancer `tools/add_course.py` après avoir complété la carte.
