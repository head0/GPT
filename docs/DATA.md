# Sources de données et licences

À relire avant de rendre le dépôt public : les lignes marquées « à confirmer » n'ont pas été vérifiées dans le texte de la licence.

| Donnée | Source | Licence | Mention à afficher |
|---|---|---|---|
| Photo, France | IGN, Géoplateforme (`ORTHOIMAGERY.ORTHOPHOTOS`) | Licence Ouverte Etalab 2.0 | IGN |
| Relief, France | IGN, LiDAR HD MNT (service d'altimétrie) | Licence Ouverte Etalab 2.0 | IGN |
| Photo, Luxembourg | Administration du cadastre et de la topographie, `ortho_latest` | CC0 d'après data.public.lu, à confirmer | Géoportail Luxembourg |
| Relief, Luxembourg | ACT, LiDAR 2024, MNT 50 cm (data.public.lu) | CC0 d'après data.public.lu, à confirmer | ACT Luxembourg |
| Photo, Wallonie | SPW, `IMAGERIE/ORTHO_LAST` | à confirmer (conditions d'utilisation du SPW) | SPW |
| Obstacles et lignes de trou | OpenStreetMap | ODbL 1.0 | © les contributeurs d'OpenStreetMap |

Conséquences pratiques :

- **OpenStreetMap (ODbL)** : attribution obligatoire, et les fichiers `osm.json` (base dérivée) doivent rester sous ODbL s'ils sont redistribués.
- Les tuiles et le relief stockés dans `site/c/` sont des copies redistribuées : c'est ce point que la licence de chaque source doit autoriser.
- Bibliothèques embarquées : Leaflet (BSD 2 clauses), polices Barlow (SIL Open Font License). Leurs licences sont dans `site/vendor/leaflet/` et `site/fonts/`.
