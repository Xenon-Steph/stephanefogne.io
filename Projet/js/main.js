/* =====================================================================
   main.js - GéoMon Arena : relie le GPS, la carte, la caméra, les lieux
   et la collection du joueur
   ===================================================================== */
import { distanceMetres, pointAleatoire, capVers, formaterDistance } from './geo.js';
import { ESPECES, especeParId, tirerEspece, tirerNiveau, xpPourNiveau } from './creatures.js';
import { demarrerCombat } from './combat.js';
import { chargerLieux, environnement, choisirArenes } from './lieux.js';
import { initCarte, majCarte, rafraichirTaille, recentrer } from './carte.js';
import { initAR, majCreatures, demarrerCapteurs, setActif, getCap,
         animerCapture, rebond, afficherBallMain } from './ar.js';

// --- Règles du jeu (tu peux les modifier) ---
const PORTEE_CAPTURE = 40;            // on capture à moins de 40 m
const PORTEE_ARENE = 60;              // on entre dans une arène à moins de 60 m
const NB_CREATURES = 8;               // créatures sauvages autour du joueur
const DUREE_VIE = 30 * 60 * 1000;     // une créature sauvage disparaît après 30 min
const RAYON_OUBLI = 600;              // on oublie celles à plus de 600 m
const ATTENTE_OBJETS = 10 * 60 * 1000;// 10 min entre deux récompenses d'une même arène

// --- État du jeu ---
let maPosition = null;
let lieux = [];                       // vrais lieux (Wikipédia)
let arenes = [];
let creatures = charger('geomon_creatures', []);       // créatures sauvages
let equipe = chargerEquipe();                          // mes créatures capturées
let inventaire = charger('geomon_inventaire', { balls: 30, potions: 2 });
let recompenses = charger('geomon_recompenses', {});   // idArène -> date de la dernière récompense
let arenesBattues = charger('geomon_arenes_battues', {});
let captureEnCours = false;
let vueActuelle = 'carte';
let zoneActuelle = null;

const statut = document.getElementById('statut');
const toastEl = document.getElementById('toast');

// ---------------------------------------------------------------------
// Sauvegarde (localStorage, protégé par try/catch)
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
    localStorage.setItem('geomon_equipe', JSON.stringify(equipe));
    localStorage.setItem('geomon_inventaire', JSON.stringify(inventaire));
    localStorage.setItem('geomon_recompenses', JSON.stringify(recompenses));
    localStorage.setItem('geomon_arenes_battues', JSON.stringify(arenesBattues));
  } catch (e) { /* le jeu marche quand même */ }
}

function nouvelId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// L'ancienne version comptait les captures par espèce ({ flammeche: 2 }).
// Maintenant chaque créature est unique (niveau, expérience…) : on convertit.
function chargerEquipe() {
  const equipeSauvee = charger('geomon_equipe', null);
  if (equipeSauvee) return equipeSauvee;
  const ancienne = charger('geomon_collection', {});
  const liste = [];
  for (const [espece, nombre] of Object.entries(ancienne)) {
    for (let i = 0; i < nombre; i++) liste.push({ id: nouvelId(), espece, niveau: 5, xp: 0 });
  }
  return liste;
}

// ---------------------------------------------------------------------
// Apparition des créatures (selon l'environnement réel)
// ---------------------------------------------------------------------
function distanceA(objet) {
  return distanceMetres(maPosition.lat, maPosition.lon, objet.lat, objet.lon);
}

function nouvelleCreature(dMin, dMax) {
  const p = pointAleatoire(maPosition.lat, maPosition.lon, dMin, dMax);
  // Les types favorisés dépendent du lieu réel le plus proche du point d'apparition
  const { types } = environnement(lieux, p.lat, p.lon);
  const espece = tirerEspece(types);
  return {
    id: nouvelId(),
    espece: espece.id,
    niveau: tirerNiveau(espece),
    lat: p.lat,
    lon: p.lon,
    expire: Date.now() + DUREE_VIE
  };
}

function completerCreatures() {
  if (!maPosition) return;
  const maintenant = Date.now();
  creatures = creatures.filter(c => c.expire > maintenant && distanceA(c) < RAYON_OUBLI && c.niveau);

  if (!creatures.some(c => distanceA(c) <= PORTEE_CAPTURE)) {
    creatures.push(nouvelleCreature(8, PORTEE_CAPTURE - 5));   // toujours une capturable
  }
  while (creatures.length < NB_CREATURES) {
    creatures.push(nouvelleCreature(50, 250));
  }
  sauver();
}

// ---------------------------------------------------------------------
// Capture (appelée par ar.js quand la GéoBall touche une créature)
// ---------------------------------------------------------------------
function peutLancer() {
  if (captureEnCours) return false;
  if (inventaire.balls <= 0) {
    toast('Plus de GéoBalls ! Va dans une arène 🏟️ pour en récupérer.');
    return false;
  }
  inventaire.balls--;
  sauver();
  majHud();
  return true;
}

function surImpact(id, precision, ball) {
  const creature = creatures.find(c => c.id === id);
  if (!creature) { rebond(ball); return; }
  const espece = especeParId(creature.espece);

  if (distanceA(creature) > PORTEE_CAPTURE) {
    toast(`${espece.nom} est trop loin (${formaterDistance(distanceA(creature))}). Approche-toi !`);
    inventaire.balls++;                     // on rend la ball
    sauver();
    majHud();
    rebond(ball);
    return;
  }

  // Chance de capture : rareté de l'espèce, niveau, et précision du lancer
  let qualite = 'Bien';
  let bonus = 1;
  if (precision > 0.7) { qualite = 'Excellent !'; bonus = 1.5; }
  else if (precision > 0.4) { qualite = 'Super !'; bonus = 1.25; }
  const chance = Math.min(0.95, espece.chance * bonus * (1 - creature.niveau * 0.015));
  const reussite = Math.random() < chance;

  toast(`${qualite} (${Math.round(chance * 100)} % de chances)`);
  if (navigator.vibrate) navigator.vibrate(60);
  captureEnCours = true;

  animerCapture(id, ball, reussite, () => {
    captureEnCours = false;
    if (reussite) {
      equipe.push({ id: nouvelId(), espece: espece.id, niveau: creature.niveau, xp: 0 });
      creatures = creatures.filter(c => c.id !== id);
      sauver();
      if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
      toast(`🎉 ${espece.emoji} ${espece.nom} Niv. ${creature.niveau} capturé !`);
      rafraichir();
      afficherGeodex();
    } else {
      toast(`Oh non ! ${espece.nom} s'est échappé… Réessaie !`);
    }
  });
}

function surRate() {
  toast('Raté ! Vise mieux 🎯');
}

function surInfo(id) {
  const c = creatures.find(x => x.id === id);
  if (!c) return;
  const e = especeParId(c.espece);
  const d = distanceA(c);
  toast(d <= PORTEE_CAPTURE
    ? `${e.emoji} ${e.nom} Niv. ${c.niveau} (${e.type}) : glisse la GéoBall vers lui !`
    : `${e.emoji} ${e.nom} Niv. ${c.niveau} : trop loin (${formaterDistance(d)}), approche-toi`);
}

// ---------------------------------------------------------------------
// Arènes
// ---------------------------------------------------------------------
function infosArene(arene) {
  const derniere = recompenses[arene.id] || 0;
  const attente = Math.ceil((derniere + ATTENTE_OBJETS - Date.now()) / 60000);
  return { attente: Math.max(0, attente), battue: !!arenesBattues[arene.id] };
}

function recompenseArene(arene) {
  if (distanceA(arene) > PORTEE_ARENE || infosArene(arene).attente > 0) return;
  const balls = 3 + Math.floor(Math.random() * 4);           // 3 à 6 GéoBalls
  const potion = Math.random() < 0.4 ? 1 : 0;                 // 40 % de chance d'une potion
  inventaire.balls += balls;
  inventaire.potions += potion;
  recompenses[arene.id] = Date.now();
  sauver();
  majHud();
  if (navigator.vibrate) navigator.vibrate(80);
  toast(`🎁 +${balls} GéoBalls${potion ? ' et +1 potion 🧪' : ''} à ${arene.nom} !`);
}

function defierArene(arene) {
  if (distanceA(arene) > PORTEE_ARENE) return;
  if (equipe.length === 0) {
    toast("Capture d'abord au moins une créature pour pouvoir combattre !");
    return;
  }
  setActif(false);                       // on met la caméra AR en pause pendant le combat
  demarrerCombat({ equipe, arene, inventaire, onFin: (resultat) => finCombat(arene, resultat) });
}

function finCombat(arene, resultat) {
  const messages = [];

  if (resultat.victoire) {
    // Expérience pour chaque créature qui a combattu
    const xpGagnee = 15 + resultat.niveauChampion * 6;
    for (const id of resultat.participants) {
      const c = equipe.find(x => x.id === id);
      if (!c) continue;
      c.xp += xpGagnee;
      while (c.xp >= xpPourNiveau(c.niveau)) {        // on peut monter plusieurs niveaux d'un coup
        c.xp -= xpPourNiveau(c.niveau);
        c.niveau++;
        messages.push(`${especeParId(c.espece).nom} passe au niveau ${c.niveau} !`);
      }
    }
    // Récompense (plus grosse la première fois)
    const premiereFois = !arenesBattues[arene.id];
    arenesBattues[arene.id] = Date.now();
    const balls = premiereFois ? 10 : 4;
    inventaire.balls += balls;
    inventaire.potions += 1;
    messages.unshift(`+${xpGagnee} XP · +${balls} GéoBalls · +1 potion`);
  }

  sauver();
  majHud();
  afficherGeodex();
  afficherVue('carte');
  if (messages.length) toast(messages.join(' · '));
}

async function majLieux() {
  lieux = await chargerLieux(maPosition.lat, maPosition.lon);
  arenes = choisirArenes(lieux);
  rafraichir();
}

// ---------------------------------------------------------------------
// Affichage
// ---------------------------------------------------------------------
function rafraichir() {
  majCarte(maPosition, creatures, arenes, { portee: PORTEE_CAPTURE, porteeArene: PORTEE_ARENE });
  majCreatures(maPosition, creatures, PORTEE_CAPTURE);
  majZone();
}

function majZone() {
  if (!maPosition) return;
  const { lieu, types } = environnement(lieux, maPosition.lat, maPosition.lon);
  zoneActuelle = { lieu, types };
  const emojis = [...new Set(types)].map(t => ESPECES.find(e => e.type === t)?.emoji || '').join(' ');
  statut.textContent = lieu
    ? `📍 Près de ${lieu.nom} · bonus ${emojis}`
    : `📍 ${maPosition.lat.toFixed(5)}, ${maPosition.lon.toFixed(5)} (±${Math.round(maPosition.precision)} m)${emojis ? ' · bonus ' + emojis : ''}`;
}

function majHud() {
  document.getElementById('hud-balls').textContent = `🔴 ${inventaire.balls}`;
  document.getElementById('inventaire').textContent =
    `🔴 ${inventaire.balls} GéoBalls · 🧪 ${inventaire.potions} potions`;
  afficherBallMain(inventaire.balls > 0);
}

let minuteurToast = null;
function toast(message) {
  toastEl.textContent = message;
  toastEl.classList.add('visible');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => toastEl.classList.remove('visible'), 3000);
}

// Aide de la vue caméra : la créature la plus proche et où tourner
function majAideCamera() {
  const aide = document.getElementById('aide-camera');
  if (!maPosition || vueActuelle !== 'camera') return;
  const proches = creatures.map(c => ({ c, d: distanceA(c) })).sort((a, b) => a.d - b.d);
  if (proches.length === 0) { aide.textContent = 'Aucune créature autour…'; return; }

  const { c, d } = proches[0];
  const espece = especeParId(c.espece);
  let ecart = capVers(maPosition.lat, maPosition.lon, c.lat, c.lon) - getCap();
  ecart = ((ecart + 540) % 360) - 180;
  let direction = 'devant toi 👀';
  if (ecart > 20) direction = 'tourne à droite ➡️';
  if (ecart < -20) direction = '⬅️ tourne à gauche';
  aide.textContent = `${espece.emoji} ${espece.nom} Niv. ${c.niveau} à ${formaterDistance(d)} : ${direction}`;
}

function afficherGeodex() {
  // 1) Espèces découvertes
  const especesVues = new Set(equipe.map(c => c.espece));
  document.getElementById('geodex-compteur').textContent =
    `${especesVues.size} / ${ESPECES.length} espèces découvertes`;

  const grille = document.getElementById('geodex-grille');
  grille.innerHTML = '';
  for (const e of ESPECES) {
    const nb = equipe.filter(c => c.espece === e.id).length;
    const fiche = document.createElement('div');
    fiche.className = 'fiche' + (nb ? '' : ' inconnue');
    fiche.style.borderColor = nb ? e.couleur : '#ccc';
    fiche.innerHTML = nb
      ? `<div class="fiche-emoji">${e.emoji}</div><strong>${e.nom}</strong><br>
         <small>${e.type} · ${e.rarete}</small><div class="fiche-nb">× ${nb}</div>`
      : `<div class="fiche-emoji">❓</div><strong>???</strong><br><small>${e.rarete}</small>`;
    grille.appendChild(fiche);
  }

  // 2) Mon équipe, de la plus forte à la plus faible
  const liste = document.getElementById('equipe-liste');
  liste.innerHTML = equipe.length ? '' : '<p>Aucune créature pour l\'instant. Va en capturer !</p>';
  for (const c of [...equipe].sort((a, b) => b.niveau - a.niveau)) {
    const e = especeParId(c.espece);
    const ligne = document.createElement('div');
    ligne.className = 'ligne-equipe';
    ligne.innerHTML = `<span class="pastille" style="background:${e.couleur}">${e.emoji}</span>
                       <strong>${e.nom}</strong>
                       <span>Niv. ${c.niveau} · ${c.xp}/${xpPourNiveau(c.niveau)} XP</span>`;
    liste.appendChild(ligne);
  }
}

function afficherVue(nom) {
  vueActuelle = nom;
  document.querySelectorAll('.vue').forEach(v => v.classList.toggle('active', v.id === 'vue-' + nom));
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('active', b.dataset.vue === nom));
  setActif(nom === 'camera');
  if (nom === 'camera') demarrerCapteurs();   // après un clic : autorisé par le navigateur
  if (nom === 'carte') rafraichirTaille();
  if (nom === 'geodex') afficherGeodex();
}

// ---------------------------------------------------------------------
// GPS
// ---------------------------------------------------------------------
let positionDernierChargement = null;

async function surPosition(pos) {
  const premiereFois = !maPosition;
  maPosition = { lat: pos.coords.latitude, lon: pos.coords.longitude, precision: pos.coords.accuracy };

  // Recharger les lieux au début, puis tous les 400 m parcourus
  if (!positionDernierChargement ||
      distanceMetres(maPosition.lat, maPosition.lon, positionDernierChargement.lat, positionDernierChargement.lon) > 400) {
    positionDernierChargement = { ...maPosition };
    await majLieux();
  }
  if (premiereFois) completerCreatures();
  rafraichir();
}

function surErreurGPS(err) {
  statut.textContent = '⚠️ GPS indisponible : ' + err.message + ' (autorise la localisation et utilise HTTPS)';
}

// ---------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------
initCarte('carte', {
  capturer: (id) => {
    afficherVue('camera');
    const c = creatures.find(x => x.id === id);
    if (c) toast(`Trouve ${especeParId(c.espece).nom} et glisse la GéoBall vers lui !`);
  },
  recompense: recompenseArene,
  defier: defierArene,
  infosArene
});
initAR(document.getElementById('scene3d'), document.getElementById('video'),
       { peutLancer, surImpact, surRate, surInfo });

document.querySelectorAll('nav button').forEach(b => {
  b.addEventListener('click', () => afficherVue(b.dataset.vue));
});
document.getElementById('recentrer').addEventListener('click', () => recentrer(maPosition));

// Réinitialiser : double appui en 3 s (on évite confirm(), qui bloque la page)
let demandeReinit = 0;
document.getElementById('reinitialiser').addEventListener('click', () => {
  if (Date.now() - demandeReinit > 3000) {
    demandeReinit = Date.now();
    toast('Appuie encore une fois pour tout effacer');
    return;
  }
  equipe = [];
  inventaire = { balls: 30, potions: 2 };
  recompenses = {};
  arenesBattues = {};
  sauver();
  majHud();
  afficherGeodex();
  toast('Partie remise à zéro');
});

if ('geolocation' in navigator) {
  navigator.geolocation.watchPosition(surPosition, surErreurGPS, {
    enableHighAccuracy: true,
    maximumAge: 5000
  });
} else {
  statut.textContent = '⚠️ Géolocalisation non supportée';
}

setInterval(() => { completerCreatures(); rafraichir(); }, 60 * 1000);
setInterval(majAideCamera, 300);

majHud();
afficherGeodex();
