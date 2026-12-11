/* =====================================================================
   carte.js - Vue carte avec Leaflet (comme au TD1)
   Leaflet est chargé dans index.html : on utilise la variable globale L.
   ===================================================================== */
import { distanceMetres, formaterDistance } from './geo.js';
import { especeParId } from './creatures.js';

let carte, marqueurJoueur, cercleCapture;
let dejaCentree = false;
const marqueursCreatures = new Map();     // id de la créature -> marqueur Leaflet
const marqueursArenes = new Map();        // id de l'arène -> marqueur Leaflet
let actions = {};                         // fonctions fournies par main.js
let etat = null;                          // dernière position + réglages (pour les popups)

export function initCarte(idElement, fonctions) {
  actions = fonctions;   // { capturer(id), recompense(arene), defier(arene), infosArene(arene) }

  carte = L.map(idElement, { zoomControl: false }).setView([43.7, 7.27], 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  }).addTo(carte);
}

export function rafraichirTaille() {
  if (carte) carte.invalidateSize();
}

export function recentrer(maPosition) {
  if (carte && maPosition) carte.setView([maPosition.lat, maPosition.lon], 17);
}

export function majCarte(maPosition, creatures, arenes, reglages) {
  if (!carte || !maPosition) return;
  etat = { maPosition, ...reglages };     // reglages = { portee, porteeArene }
  const ici = [maPosition.lat, maPosition.lon];

  // --- Le joueur + son cercle de capture ---
  if (!marqueurJoueur) {
    cercleCapture = L.circle(ici, {
      radius: reglages.portee, color: '#3a86ff', weight: 1, fillOpacity: 0.08
    }).addTo(carte);
    marqueurJoueur = L.circleMarker(ici, {
      radius: 9, color: 'white', weight: 3, fillColor: '#3a86ff', fillOpacity: 1
    }).addTo(carte);
  } else {
    marqueurJoueur.setLatLng(ici);
    cercleCapture.setLatLng(ici);
  }
  if (!dejaCentree) { recentrer(maPosition); dejaCentree = true; }

  majCreaturesCarte(creatures);
  majArenesCarte(arenes);
}

// ---------------------------------------------------------------------
// Créatures sauvages
// ---------------------------------------------------------------------
function majCreaturesCarte(creatures) {
  const ids = new Set(creatures.map(c => c.id));
  for (const [id, m] of marqueursCreatures) {
    if (!ids.has(id)) { m.remove(); marqueursCreatures.delete(id); }
  }
  for (const c of creatures) {
    if (marqueursCreatures.has(c.id)) continue;
    const espece = especeParId(c.espece);
    const icone = L.divIcon({
      className: '',
      html: `<div class="marqueur-creature" style="background:${espece.couleur}">${espece.emoji}</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18]
    });
    const marqueur = L.marker([c.lat, c.lon], { icon: icone }).addTo(carte);
    marqueur.bindPopup('');
    // Contenu recalculé à chaque ouverture : la distance change quand on marche
    marqueur.on('popupopen', () => marqueur.setPopupContent(popupCreature(c, espece)));
    marqueursCreatures.set(c.id, marqueur);
  }
}

function popupCreature(creature, espece) {
  const { maPosition, portee } = etat;
  const d = distanceMetres(maPosition.lat, maPosition.lon, creature.lat, creature.lon);
  const div = document.createElement('div');
  div.innerHTML = `<strong>${espece.emoji} ${espece.nom}</strong> · Niv. ${creature.niveau}<br>
                   Type ${espece.type} · ${espece.rarete}<br>À ${formaterDistance(d)}`;
  if (d <= portee) {
    ajouterBouton(div, 'Capturer !', 'bouton-capturer', () => actions.capturer(creature.id));
  } else {
    div.innerHTML += `<br><em>Approche-toi à moins de ${portee} m</em>`;
  }
  return div;
}

// ---------------------------------------------------------------------
// Arènes (vrais lieux de Nice)
// ---------------------------------------------------------------------
function majArenesCarte(arenes) {
  const ids = new Set(arenes.map(a => a.id));
  for (const [id, m] of marqueursArenes) {
    if (!ids.has(id)) { m.remove(); marqueursArenes.delete(id); }
  }
  for (const a of arenes) {
    if (marqueursArenes.has(a.id)) continue;
    const champion = especeParId(a.champion.espece);
    const icone = L.divIcon({
      className: '',
      html: `<div class="marqueur-arene" style="border-color:${champion.couleur}"><span>🏟️</span></div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 40]
    });
    const marqueur = L.marker([a.lat, a.lon], { icon: icone, zIndexOffset: 500 }).addTo(carte);
    marqueur.bindPopup('');
    marqueur.on('popupopen', () => marqueur.setPopupContent(popupArene(a, champion)));
    marqueursArenes.set(a.id, marqueur);
  }
}

function popupArene(arene, champion) {
  const { maPosition, porteeArene } = etat;
  const d = distanceMetres(maPosition.lat, maPosition.lon, arene.lat, arene.lon);
  const info = actions.infosArene(arene);      // { attente: minutes avant la prochaine récompense, battue }

  const div = document.createElement('div');
  div.className = 'popup-arene';
  div.innerHTML = `<strong>🏟️ Arène ${arene.nom}</strong><br>
    Champion : ${champion.emoji} ${champion.nom} Niv. ${arene.champion.niveau}
    ${info.battue ? '<br>✅ Tu as déjà battu cette arène' : ''}<br>
    À ${formaterDistance(d)} ·
    <a href="https://fr.wikipedia.org/?curid=${arene.id}" target="_blank" rel="noopener">Wikipédia</a>`;

  if (d <= porteeArene) {
    if (info.attente > 0) {
      div.innerHTML += `<br><em>🎁 Objets à nouveau dans ${info.attente} min</em>`;
    } else {
      ajouterBouton(div, '🎁 Récupérer des objets', 'bouton-objets', () => actions.recompense(arene));
    }
    ajouterBouton(div, '⚔️ Défier le champion', 'bouton-capturer', () => actions.defier(arene));
  } else {
    div.innerHTML += `<br><em>Approche-toi à moins de ${porteeArene} m pour entrer</em>`;
  }
  return div;
}

function ajouterBouton(div, texte, classe, action) {
  const bouton = document.createElement('button');
  bouton.className = classe;
  bouton.textContent = texte;
  bouton.onclick = () => { carte.closePopup(); action(); };
  div.appendChild(document.createElement('br'));
  div.appendChild(bouton);
}
