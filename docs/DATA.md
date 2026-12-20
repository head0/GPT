# Sources de données et licences

Le dépôt contient des **copies** de données publiques (photos aériennes, relief, obstacles). Les rendre publiques revient à les redistribuer : chaque source doit donc l'autoriser. État vérifié le 20 décembre 2026.

| Donnée | Source | Licence | Mention affichée |
|---|---|---|---|
| Photo, France | IGN, Géoplateforme (`ORTHOIMAGERY.ORTHOPHOTOS`) | Licence Ouverte Etalab 2.0 | IGN |
| Relief, France | IGN, LiDAR HD MNT (service d'altimétrie) | Licence Ouverte Etalab 2.0 | IGN |
| Photo, Luxembourg | Administration du cadastre et de la topographie (ACT), `ortho_latest` | CC0 1.0 (domaine public) | Géoportail Luxembourg |
| Relief, Luxembourg | ACT, LiDAR 2024, MNT 50 cm | CC0 1.0 (domaine public) | ACT Luxembourg |
| Photo, Wallonie | Service public de Wallonie (SPW), `IMAGERIE/ORTHO_LAST` | CC BY 4.0 | SPW Wallonie |
| Obstacles et lignes de trou | OpenStreetMap | ODbL 1.0 | © les contributeurs d'OpenStreetMap |

## D'où vient chaque information

- **Luxembourg** : licence `cc-zero` déclarée sur data.public.lu pour le jeu « Lidar 2024 - Relevé 3D du territoire luxembourgeois » et pour l'orthophoto officielle ; les fiches INSPIRE de l'ACT disent la même chose (« Creative Commons 1.0 Universal (CC0 1.0) Public Domain Dedication »).
- **Wallonie** : la fiche INSPIRE des orthophotos du SPW indique « Licence CC-BY 4.0 ».
- **France** : l'IGN diffuse ses données publiques sous Licence Ouverte Etalab 2.0. Point non revérifié ce jour-là, à relire sur geoservices.ign.fr en cas de doute.
- **OpenStreetMap** : ODbL 1.0, voir openstreetmap.org/copyright.

## Ce que ça impose

- **Citer les sources.** Obligatoire pour la Licence Ouverte, CC BY 4.0 et ODbL ; facultatif mais correct pour CC0. L'app affiche la mention en bas de carte selon le pays (`attribution` dans `showCourse`, `site/app.js`). Garder cette mention dans toute réutilisation.
- **OpenStreetMap (ODbL).** Les fichiers `osm.json` sont une base dérivée : s'ils sont redistribués, ils restent sous ODbL. La licence choisie pour le code ne s'applique donc pas à eux.
- **Le code et les données sont deux choses.** La licence open source du dépôt couvre le code (`site/app.js`, `site/sw.js`, `tools/`). Les données de `site/c/` gardent la licence de leur source, tableau ci-dessus.

## Point resté ouvert

Les photos wallonnes ont été récupérées par le service web de visualisation du SPW, qui a ses propres conditions d'accès et d'utilisation (document « LicServicesSPW », sur geoportail.wallonie.be). Elles n'ont pas été lues. La donnée elle-même est en CC BY 4.0 ; si ces conditions posaient problème, la voie propre serait de télécharger les orthophotos depuis le Géoportail de la Wallonie plutôt que de passer par le service de visualisation.

## Bibliothèques embarquées

- Leaflet 1.9.4, licence BSD 2 clauses : `site/vendor/leaflet/LICENSE`.
- Polices Barlow et Barlow Semi Condensed, SIL Open Font License 1.1 : `site/fonts/LICENSE`.
