/* =====================================================================
   lieux.js - Les vrais lieux autour du joueur (API Wikipédia)
   ---------------------------------------------------------------------
   Wikipédia connaît la position GPS de ses articles : en lui donnant nos
   coordonnées, elle renvoie les lieux proches (places, jardins, églises…).
   On s'en sert pour :
     1) deviner l'environnement (jardin -> Plante, quai -> Eau…)
     2) placer les arènes sur de vrais monuments
   API : https://fr.wikipedia.org/w/api.php?action=query&list=geosearch
   ===================================================================== */
import { distanceMetres } from './geo.js';
import { ESPECES } from './creatures.js';

const CLE_CACHE = 'geomon_lieux';
const RAYON_RECHERCHE = 1500;          // mètres
const RAYON_ENVIRONNEMENT = 150;       // un lieu influence les apparitions jusqu'à 150 m

// Articles qui ne sont pas des lieux (événements, statistiques…)
const EXCLUS = /attaque|attentat|bataille|siège|prise de|festival|cup|open |unité urbaine|aire urbaine|élection|liste |arrondissement|canton|^nice$|histoire|carnaval/i;

// Mots du titre -> types de créatures favorisés
const REGLES_TYPES = [
  { regex: /quai|plage|port|baie|lac|fontaine|bassin|mer|rivière|paillon|promenade des anglais/i, type: 'Eau' },
  { regex: /jardin|parc|square|colline|bois|arboretum|promenade du paillon|coulée verte/i,       type: 'Plante' },
  { regex: /château|tour|fort|pont|rempart|palais|caserne|monument|statue|colonne/i,             type: 'Roche' },
  { regex: /église|cathédrale|chapelle|cimetière|synagogue|temple|monastère|abbaye|basilique/i,  type: 'Spectre' },
  { regex: /gare|stade|tram|aéroport|centrale|casino|cinéma|théâtre|opéra/i,                     type: 'Électrique' },
  { regex: /place|marché|cours|rue|avenue|boulevard/i,                                            type: 'Feu' },
  { regex: /musée|galerie|observatoire|villa/i,                                                   type: 'Glace' },
];

export function detecterTypes(nom) {
  return REGLES_TYPES.filter(r => r.regex.test(nom)).map(r => r.type);
}

// ---------------------------------------------------------------------
// Chargement (avec cache dans localStorage pour ne pas rappeler l'API sans arrêt)
// ---------------------------------------------------------------------
function lireCache() {
  try { return JSON.parse(localStorage.getItem(CLE_CACHE)); } catch (e) { return null; }
}

export async function chargerLieux(lat, lon) {
  const cache = lireCache();
  const unJour = 24 * 3600 * 1000;
  if (cache && Date.now() - cache.date < unJour &&
      distanceMetres(lat, lon, cache.lat, cache.lon) < 400) {
    return cache.lieux;          // on est resté dans le même quartier : pas besoin de recharger
  }

  const url = 'https://fr.wikipedia.org/w/api.php?action=query&list=geosearch' +
              `&gscoord=${lat}|${lon}&gsradius=${RAYON_RECHERCHE}&gslimit=60&format=json&origin=*`;
  try {
    const reponse = await fetch(url);
    const json = await reponse.json();
    const lieux = json.query.geosearch
      .filter(p => !EXCLUS.test(p.title))
      .map(p => ({
        id: p.pageid,
        nom: p.title.replace(/ \(Nice\)$/, ''),
        lat: p.lat,
        lon: p.lon,
        types: detecterTypes(p.title)
      }));
    try {
      localStorage.setItem(CLE_CACHE, JSON.stringify({ date: Date.now(), lat, lon, lieux }));
    } catch (e) { /* stockage plein ou interdit */ }
    return lieux;
  } catch (e) {
    console.warn('Wikipédia injoignable, on continue sans les lieux', e);
    return cache ? cache.lieux : [];
  }
}

// ---------------------------------------------------------------------
// Environnement : quels types sont favorisés à cet endroit ?
// ---------------------------------------------------------------------
export function environnement(lieux, lat, lon) {
  let plusProche = null;
  let dMin = RAYON_ENVIRONNEMENT;
  for (const l of lieux) {
    if (l.types.length === 0) continue;
    const d = distanceMetres(lat, lon, l.lat, l.lon);
    if (d < dMin) { dMin = d; plusProche = l; }
  }

  const types = plusProche ? [...plusProche.types] : [];
  // La nuit (20h - 6h), les spectres sortent !
  const heure = new Date().getHours();
  if (heure >= 20 || heure < 6) types.push('Spectre');

  return { lieu: plusProche, types };
}

// ---------------------------------------------------------------------
// Arènes : les lieux les plus "remarquables", espacés d'au moins 80 m
// ---------------------------------------------------------------------

// Hasard "fixe" : le même lieu donne toujours le même champion
function hasardFixe(graine) {
  const x = Math.sin(graine * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export function choisirArenes(lieux, nbMax = 8) {
  const arenes = [];
  for (const l of lieux) {
    if (arenes.length >= nbMax) break;
    if (l.types.length === 0) continue;                       // pas un monument / lieu typé
    const tropPres = arenes.some(a => distanceMetres(a.lat, a.lon, l.lat, l.lon) < 80);
    if (tropPres) continue;

    // Le champion de l'arène est du type du lieu (Jardin -> champion Plante)
    const candidats = ESPECES.filter(e => e.type === l.types[0]);
    const liste = candidats.length ? candidats : ESPECES.filter(e => e.rarete !== 'Légendaire');
    const espece = liste[Math.floor(hasardFixe(l.id) * liste.length)];
    const niveau = 5 + Math.floor(hasardFixe(l.id + 1) * 11);   // niveau 5 à 15

    arenes.push({ ...l, champion: { espece: espece.id, niveau } });
  }
  return arenes;
}
