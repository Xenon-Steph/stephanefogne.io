/* =====================================================================
   main.js - Le jeu GéoMon : relie le GPS, la carte, la caméra et le Géodex
   ===================================================================== */
import { distanceMetres, pointAleatoire, capVers, formaterDistance } from './geo.js';
import { ESPECES, especeParId, tirerEspece } from './creatures.js';
import { initCarte, majCarte, rafraichirTaille, recentrer } from './carte.js';
import { initAR, majCreatures, demarrerCapteurs, setActif, lancerBall, getCap } from './ar.js';

// --- Règles du jeu (tu peux les modifier) ---
const PORTEE_CAPTURE = 40;            // on capture à moins de 40 m
const NB_CREATURES = 8;               // nombre de créatures autour du joueur
const DUREE_VIE = 30 * 60 * 1000;     // une créature disparaît après 30 min
const RAYON_OUBLI = 600;              // on oublie les créatures à plus de 600 m

// --- État du jeu ---
let maPosition = null;
let creatures = charger('geomon_creatures', []);   // créatures sauvages
let collection = charger('geomon_collection', {}); // { idEspece: nombre capturé }
let captureEnCours = false;
let vueActuelle = 'carte';

const statut = document.getElementById('statut');
const toastEl = document.getElementById('toast');

// ---------------------------------------------------------------------
// Sauvegarde dans le navigateur (localStorage)
// try/catch : certains navigateurs (navigation privée) refusent le stockage
// ---------------------------------------------------------------------
function charger(cle, valeurParDefaut) {
  try {
    const texte = localStorage.getItem(cle);
    return texte ? JSON.parse(texte) : valeurParDefaut;
  } catch (e) {
    return valeurParDefaut;
  }
}

function sauver() {
  try {
    localStorage.setItem('geomon_creatures', JSON.stringify(creatures));
    localStorage.setItem('geomon_collection', JSON.stringify(collection));
  } catch (e) { /* tant pis, le jeu marche quand même */ }
}

// ---------------------------------------------------------------------
// Apparition des créatures autour du joueur
// ---------------------------------------------------------------------
function distanceA(c) {
  return distanceMetres(maPosition.lat, maPosition.lon, c.lat, c.lon);
}

function nouvelleCreature(dMin, dMax) {
  const p = pointAleatoire(maPosition.lat, maPosition.lon, dMin, dMax);
  return {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    espece: tirerEspece().id,
    lat: p.lat,
    lon: p.lon,
    expire: Date.now() + DUREE_VIE
  };
}

function completerCreatures() {
  if (!maPosition) return;
  const maintenant = Date.now();

  // On enlève celles qui ont expiré ou qui sont trop loin
  creatures = creatures.filter(c => c.expire > maintenant && distanceA(c) < RAYON_OUBLI);

  // Au moins une créature capturable tout de suite (pratique pour tester sans marcher)
  if (!creatures.some(c => distanceA(c) <= PORTEE_CAPTURE)) {
    creatures.push(nouvelleCreature(10, PORTEE_CAPTURE - 5));
  }
  // Les autres plus loin : il faut marcher pour les attraper
  while (creatures.length < NB_CREATURES) {
    creatures.push(nouvelleCreature(50, 250));
  }
  sauver();
}

// ---------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------
function tenterCapture(id) {
  if (captureEnCours) return;
  const creature = creatures.find(c => c.id === id);
  if (!creature || !maPosition) return;
  const espece = especeParId(creature.espece);
  const d = distanceA(creature);

  if (d > PORTEE_CAPTURE) {
    toast(`${espece.nom} est trop loin (${formaterDistance(d)}). Approche-toi à moins de ${PORTEE_CAPTURE} m !`);
    return;
  }

  captureEnCours = true;
  const reussite = Math.random() < espece.chance;   // les rares sont plus durs à attraper

  lancerBall(id, reussite, () => {
    captureEnCours = false;
    if (reussite) {
      collection[espece.id] = (collection[espece.id] || 0) + 1;
      creatures = creatures.filter(c => c.id !== id);
      sauver();
      toast(`🎉 ${espece.emoji} ${espece.nom} capturé !`);
      rafraichir();
      afficherGeodex();
    } else {
      toast(`Oh non ! ${espece.nom} s'est échappé de la GéoBall… Réessaie !`);
    }
  });
}

// Depuis la carte : bouton "Capturer" -> on passe en vue caméra
function capturerDepuisCarte(id) {
  afficherVue('camera');
  const espece = especeParId(creatures.find(c => c.id === id).espece);
  toast(`Trouve ${espece.nom} autour de toi et touche-le pour lancer la GéoBall !`);
}

// ---------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------
function rafraichir() {
  majCarte(maPosition, creatures, PORTEE_CAPTURE);
  majCreatures(maPosition, creatures);
}

let minuteurToast = null;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => toastEl.classList.remove('visible'), 3500);
}

// Aide dans la vue caméra : la créature capturable la plus proche et où tourner
function majAideCamera() {
  const aide = document.getElementById('aide-camera');
  if (!maPosition || vueActuelle !== 'camera') return;

  const proches = creatures
    .map(c => ({ c, d: distanceA(c) }))
    .sort((a, b) => a.d - b.d);
  if (proches.length === 0) { aide.textContent = 'Aucune créature autour…'; return; }

  const { c, d } = proches[0];
  const espece = especeParId(c.espece);
  // Écart entre la direction de la créature et la direction où je regarde
  let ecart = capVers(maPosition.lat, maPosition.lon, c.lat, c.lon) - getCap();
  ecart = ((ecart + 540) % 360) - 180;                 // ramené entre -180 et +180
  let direction = 'devant toi 👀';
  if (ecart > 20) direction = 'tourne à droite ➡️';
  if (ecart < -20) direction = '⬅️ tourne à gauche';

  aide.textContent = `${espece.emoji} ${espece.nom} à ${formaterDistance(d)} : ${direction}`;
}

function afficherGeodex() {
  const grille = document.getElementById('geodex-grille');
  const nbEspeces = ESPECES.filter(e => collection[e.id]).length;
  document.getElementById('geodex-compteur').textContent =
    `${nbEspeces} / ${ESPECES.length} espèces découvertes`;

  grille.innerHTML = '';
  for (const e of ESPECES) {
    const nb = collection[e.id] || 0;
    const carteEspece = document.createElement('div');
    carteEspece.className = 'fiche' + (nb ? '' : ' inconnue');
    carteEspece.style.borderColor = nb ? e.couleur : '#ccc';
    carteEspece.innerHTML = nb
      ? `<div class="fiche-emoji">${e.emoji}</div><strong>${e.nom}</strong><br>
         <small>${e.type} · ${e.rarete}</small><div class="fiche-nb">× ${nb}</div>`
      : `<div class="fiche-emoji">❓</div><strong>???</strong><br><small>${e.rarete}</small>`;
    grille.appendChild(carteEspece);
  }
}

function afficherVue(nom) {
  vueActuelle = nom;
  document.querySelectorAll('.vue').forEach(v => v.classList.toggle('active', v.id === 'vue-' + nom));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.vue === nom));

  setActif(nom === 'camera');
  if (nom === 'camera') demarrerCapteurs();   // appelé après un clic : autorisé par le navigateur
  if (nom === 'carte') rafraichirTaille();
  if (nom === 'geodex') afficherGeodex();
}

// ---------------------------------------------------------------------
// GPS
// ---------------------------------------------------------------------
function surPosition(pos) {
  const premiereFois = !maPosition;
  maPosition = {
    lat: pos.coords.latitude,
    lon: pos.coords.longitude,
    precision: pos.coords.accuracy
  };
  statut.textContent = `📍 ${maPosition.lat.toFixed(5)}, ${maPosition.lon.toFixed(5)} (±${Math.round(maPosition.precision)} m)`;

  if (premiereFois) completerCreatures();
  rafraichir();
}

function surErreurGPS(err) {
  statut.textContent = '⚠️ GPS indisponible : ' + err.message + ' (autorise la localisation et utilise HTTPS)';
}

// ---------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------
initCarte('carte', capturerDepuisCarte);
initAR(document.getElementById('scene3d'), document.getElementById('video'), tenterCapture);

document.querySelectorAll('nav button').forEach(b => {
  b.addEventListener('click', () => afficherVue(b.dataset.vue));
});
document.getElementById('recentrer').addEventListener('click', () => recentrer(maPosition));
document.getElementById('reinitialiser').addEventListener('click', () => {
  if (!confirmerReinit()) return;
  collection = {};
  sauver();
  afficherGeodex();
  toast('Géodex remis à zéro');
});

// Double appui en 3 s pour confirmer (on évite confirm(), qui bloque la page)
let demandeReinit = 0;
function confirmerReinit() {
  if (Date.now() - demandeReinit < 3000) return true;
  demandeReinit = Date.now();
  toast('Appuie encore une fois pour effacer ton Géodex');
  return false;
}

if ('geolocation' in navigator) {
  navigator.geolocation.watchPosition(surPosition, surErreurGPS, {
    enableHighAccuracy: true,
    maximumAge: 5000
  });
} else {
  statut.textContent = '⚠️ Géolocalisation non supportée';
}

// Toutes les minutes : de nouvelles créatures apparaissent
setInterval(() => { completerCreatures(); rafraichir(); }, 60 * 1000);
// Plusieurs fois par seconde : l'aide de la vue caméra
setInterval(majAideCamera, 300);

afficherGeodex();
