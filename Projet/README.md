# GéoMon — un mini Pokémon GO en HTML/JS

Projet du module « Sensibilisation à la programmation multimédia » (2026-2027).
Des créatures 3D apparaissent autour de ta position GPS. Tu les vois sur une carte,
tu les retrouves dans la caméra du téléphone (réalité augmentée) et tu les captures
en les touchant. Ta collection est sauvegardée dans le navigateur.

## Fonctionnalités

- **Carte (Leaflet + OpenStreetMap)** : ta position, ton cercle de capture (40 m) et les créatures autour de toi.
- **Apparition aléatoire** : 8 créatures entre 10 m et 250 m, tirées au sort selon leur rareté. Elles disparaissent après 30 min et de nouvelles arrivent chaque minute.
- **Caméra en réalité augmentée (Three.js)** : flux de la caméra arrière, et créatures placées dans leur vraie direction grâce au GPS et à la boussole.
- **Capture** : on touche la créature (raycasting), une GéoBall est lancée (animation), avec une réussite qui dépend de la rareté.
- **Géodex** : la collection des 8 espèces, sauvegardée avec `localStorage`.
- **Aide à l'orientation** : « Flammèche à 23 m, tourne à droite ».
- **Fonctionne aussi sur PC** : sans boussole, on tourne la vue en glissant la souris.

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html` | Structure des 3 vues (Carte, Caméra, Géodex) et barre de navigation |
| `style.css` | Mise en page mobile |
| `js/geo.js` | Calculs GPS : distance (Haversine), conversion lat/lon → mètres Est/Nord, point aléatoire, cap |
| `js/creatures.js` | Les 8 espèces, le tirage pondéré et les modèles 3D construits avec des formes Three.js |
| `js/carte.js` | Tout ce qui concerne Leaflet |
| `js/ar.js` | Scène Three.js, caméra, boussole, placement des créatures, toucher, animation de la GéoBall |
| `js/main.js` | Règles du jeu : GPS, apparitions, capture, sauvegarde, changement de vue |

## Notions utilisées

- API Geolocation (`watchPosition`) : TD1
- Leaflet, marqueurs et cercles : TD1
- Scène, caméra, lumières et animation Three.js : TD2 et TD3
- Conversion de coordonnées GPS : TD3
- `getUserMedia` (caméra) et `deviceorientation` (boussole) : TD4
- Raycasting Three.js (savoir quel objet 3D est touché)
- `localStorage` (sauvegarde)

## Tester

- **Sur téléphone** : il faut du HTTPS, donc utiliser la version GitHub Pages.
- **En local** : Live Server (`http://127.0.0.1:5500/Projet/`). Sur PC, la vue caméra affiche un ciel et on tourne à la souris.
