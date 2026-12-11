# GéoMon Arena — un mini Pokémon GO en HTML/JS

Projet du module « Sensibilisation à la programmation multimédia » (2026-2027).
Des créatures 3D apparaissent autour de ta position GPS, selon les vrais lieux qui t'entourent.
Tu les captures en lançant une GéoBall du doigt dans la caméra (réalité augmentée), puis tu
affrontes les champions des arènes, placées sur de vrais monuments de la ville.

## Fonctionnalités

### Exploration (carte Leaflet + GPS)
- Ta position, ton cercle de capture (40 m), les créatures sauvages et les arènes.
- **Apparitions selon l'environnement réel** : le jeu interroge l'API géographique de Wikipédia pour connaître les lieux proches. Un jardin ou un parc favorise le type Plante, un quai ou une fontaine le type Eau, une église le type Spectre… La nuit, les Spectres sortent.
- Créatures de niveau 1 à 20 (les rares sont plus fortes). Elles disparaissent après 30 min.

### Capture (Three.js + caméra + boussole)
- Créatures 3D dans leur vraie direction (GPS + boussole), avec une étiquette « Niv. 7 · 12 m », en vert quand elles sont capturables.
- **Lancer au doigt** : on glisse la GéoBall vers le haut. La vitesse du geste donne la puissance, l'angle donne la direction, et la ball suit une vraie trajectoire en cloche (gravité).
- Plus le lancer est précis (« Excellent ! »), plus les chances de capture augmentent. La ball tremble trois fois avant le résultat.
- Inventaire de GéoBalls limité.

### Arènes (vrais lieux de Nice)
- Jusqu'à 8 arènes sur des monuments ou des lieux trouvés via Wikipédia, avec un lien vers l'article.
- Sur place (moins de 60 m) : on récupère des objets (GéoBalls et potions), une fois toutes les 10 min.
- Chaque arène a un champion fixe, du type du lieu.

### Combats 3D au tour par tour
- Choix de la créature, avec un conseil « super efficace / peu efficace ».
- Actions : Charge, attaque spéciale du type (avec un temps de recharge), Potion, Fuir.
- **Table des types** (Eau > Feu, Feu > Plante, Plante > Eau…) avec des dégâts ×2 ou ×0,5.
- Animations : élan, particules, clignotement, chiffres de dégâts, K.O., vibrations.
- Victoire : de l'expérience pour les créatures qui ont combattu, des montées de niveau et des récompenses.

### Géodex
- 8 espèces à découvrir, la liste de ton équipe (niveau et XP), et ton inventaire.
- Tout est sauvegardé dans le navigateur (`localStorage`).

## Organisation du code

| Fichier | Rôle |
|---|---|
| `index.html` | Structure des vues (Carte, Caméra, Géodex, Combat) |
| `style.css` | Mise en page mobile |
| `js/geo.js` | Calculs GPS : distance (Haversine), lat/lon → mètres, point aléatoire, cap |
| `js/creatures.js` | Espèces, tirage pondéré selon l'environnement, niveaux, stats, modèles 3D |
| `js/lieux.js` | API Wikipédia (geosearch), cache, environnement, choix des arènes |
| `js/carte.js` | Leaflet : joueur, créatures, arènes, popups |
| `js/ar.js` | Réalité augmentée : caméra, boussole, lancer et physique de la GéoBall, animations de capture |
| `js/combat.js` | Combat 3D : scène de l'arène, tours de jeu, table des types, effets |
| `js/main.js` | Règles du jeu, sauvegarde, liens entre les modules |

## Notions utilisées

- API Geolocation (`watchPosition`) et Leaflet : TD1
- Three.js (scène, caméra, lumières, animation) : TD2 et TD3
- Conversion de coordonnées GPS : TD3
- `getUserMedia` (caméra) et `deviceorientation` (boussole) : TD4
- API REST externe (`fetch` vers Wikipédia), avec un cache
- Raycasting, projection 3D → écran, particules (`THREE.Points`), physique simple (gravité)
- Pointer Events (gestes), Vibration API, `localStorage`

## Tester

- **Sur téléphone** : il faut du HTTPS, donc utiliser la version GitHub Pages.
- **En local** : Live Server (`http://127.0.0.1:5500/Projet/`). Sur PC, on tourne la vue à la souris et on lance la ball avec la souris.
