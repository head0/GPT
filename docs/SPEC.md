# Feuille de route

État au 20 décembre 2026 : la web app fonctionne (13 parcours), testée automatiquement dans Chrome à 390 px de large. **Jamais testée sur un vrai iPhone** : c'est la première chose à faire.

## 1. À valider sur iPhone avant tout

- Installation sur l'écran d'accueil, relance hors ligne.
- Téléchargement d'un parcours (8 à 20 Mo) et place réellement gardée par iOS.
- « Ma position » : autorisation, précision, tenue de la batterie écran allumé.
- Relief : `loadDem` utilise `DecompressionStream` (Safari 16.4 ou plus récent).
- Confort des cibles tactiles sur la carte (déplacer un point au doigt).

## 2. Suite logique, par ordre de valeur

Les trois premiers points forment une chaîne : le carnet PDF propre a besoin de trous dessinés, et les trous dessinés ont besoin de contours (greens, fairways, bunkers), qu'OpenStreetMap ne fournit pas partout.

1. **Éditeur de parcours.** Tracer au doigt, sur la photo, les contours qui manquent : green, fairway, bunkers, eau, départs, ligne de jeu. Compter 5 à 10 minutes par trou. Stocker ces tracés par parcours dans le navigateur, exportables, au même format que `osm.json` pour que tout le reste de l'app les utilise sans distinction. Deux débouchés à prévoir : les verser dans le dépôt (`site/c/<clé>/local.json`) pour que tout le monde en profite, ou les envoyer vers OpenStreetMap, ce qui est le plus durable.
2. **Vue dessinée (« plan de parcours » au propre).** Un rendu vectoriel de chaque trou à partir des contours, dans le style d'un carnet de parcours : aplats pour fairway, green, bunkers et eau, courbes de niveau fines tirées du relief, trou orienté départ en bas et green en haut, distances utiles (depuis le départ, jusqu'à l'entrée du green), arcs de distance du joueur. À produire en SVG : c'est net à toute taille et ça s'imprime sans perte. La photo reste disponible comme second fond.
3. **Sortie PDF, trou par trou.** Une page par trou reprenant la vue dessinée, plus le plan du joueur (coups, clubs, distances jouées), la pente du green et les notes. Le plus simple : une page HTML de mise en page pensée pour l'impression, que le navigateur transforme en PDF (« Imprimer > Enregistrer en PDF »), sans bibliothèque supplémentaire. En attendant la vue dessinée, une première version peut utiliser la photo comme fond.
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
