/* =====================================================================
   carte.js - Vue carte avec Leaflet (comme au TD1)
   Leaflet est chargé dans index.html : on utilise la variable globale L.
   ===================================================================== */
import { distanceMetres, formaterDistance } from './geo.js';
import { especeParId } from './creatures.js';

let carte, marqueurJoueur, cercleCapture;
let dejaCentree = false;
const marqueurs = new Map();      // id de la créature -> marqueur Leaflet
let surCapturer = null;           // fonction appelée par le bouton "Capturer"
let derniereInfo = null;          // dernière position + portée (pour les popups)

export function initCarte(idElement, callbackCapturer) {
  surCapturer = callbackCapturer;

  carte = L.map(idElement, { zoomControl: false }).setView([43.7, 7.27], 16);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap'
  }).addTo(carte);
}

// À appeler quand la carte redevient visible (sinon Leaflet se trompe de taille)
export function rafraichirTaille() {
  if (carte) carte.invalidateSize();
}

export function recentrer(maPosition) {
  if (carte && maPosition) carte.setView([maPosition.lat, maPosition.lon], 17);
}

export function majCarte(maPosition, creatures, portee) {
  if (!carte || !maPosition) return;
  derniereInfo = { maPosition, portee };
  const ici = [maPosition.lat, maPosition.lon];

  // Le joueur (point bleu) + le cercle de capture autour de lui
  if (!marqueurJoueur) {
    marqueurJoueur = L.circleMarker(ici, {
      radius: 9, color: 'white', weight: 3, fillColor: '#3a86ff', fillOpacity: 1
    }).addTo(carte);
    cercleCapture = L.circle(ici, {
      radius: portee, color: '#3a86ff', weight: 1, fillOpacity: 0.08
    }).addTo(carte);
  } else {
    marqueurJoueur.setLatLng(ici);
    cercleCapture.setLatLng(ici);
  }

  if (!dejaCentree) {
    recentrer(maPosition);
    dejaCentree = true;
  }

  // Retirer les marqueurs des créatures disparues
  const ids = new Set(creatures.map(c => c.id));
  for (const [id, m] of marqueurs) {
    if (!ids.has(id)) { m.remove(); marqueurs.delete(id); }
  }

  // Ajouter les nouvelles créatures
  for (const c of creatures) {
    if (marqueurs.has(c.id)) continue;
    const espece = especeParId(c.espece);

    const icone = L.divIcon({
      className: '',
      html: `<div class="marqueur-creature" style="background:${espece.couleur}">${espece.emoji}</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18]
    });
    const marqueur = L.marker([c.lat, c.lon], { icon: icone }).addTo(carte);

    // Le contenu de la popup est recalculé à chaque ouverture (la distance change)
    marqueur.bindPopup('');
    marqueur.on('popupopen', () => marqueur.setPopupContent(contenuPopup(c, espece)));
    marqueurs.set(c.id, marqueur);
  }
}

function contenuPopup(creature, espece) {
  const { maPosition, portee } = derniereInfo;
  const d = distanceMetres(maPosition.lat, maPosition.lon, creature.lat, creature.lon);

  const div = document.createElement('div');
  div.innerHTML = `<strong>${espece.emoji} ${espece.nom}</strong><br>
                   Type ${espece.type} · ${espece.rarete}<br>
                   À ${formaterDistance(d)}`;

  if (d <= portee) {
    const bouton = document.createElement('button');
    bouton.className = 'bouton-capturer';
    bouton.textContent = 'Capturer !';
    bouton.onclick = () => { carte.closePopup(); surCapturer(creature.id); };
    div.appendChild(document.createElement('br'));
    div.appendChild(bouton);
  } else {
    div.innerHTML += `<br><em>Approche-toi à moins de ${portee} m</em>`;
  }
  return div;
}
