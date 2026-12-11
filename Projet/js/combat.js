/* =====================================================================
   combat.js - Combats en 3D au tour par tour dans les arènes
   ---------------------------------------------------------------------
   Déroulement :
     1. le joueur choisit une créature de son équipe
     2. chacun son tour : Charge, attaque spéciale (selon le type), potion ou fuite
     3. quand une créature n'a plus de PV, elle est K.O. ;
        le joueur peut envoyer une autre créature tant qu'il en a
   ===================================================================== */
import * as THREE from 'three';
import { creerModele, especeParId, statsDe } from './creatures.js';

// Table des types : FORCES[attaquant] = types contre lesquels il est "super efficace"
const FORCES = {
  'Feu':        ['Plante', 'Glace'],
  'Eau':        ['Feu', 'Roche'],
  'Plante':     ['Eau', 'Roche'],
  'Électrique': ['Eau'],
  'Roche':      ['Feu', 'Électrique', 'Glace'],
  'Glace':      ['Plante'],
  'Spectre':    ['Spectre'],
  'Légendaire': ['Spectre', 'Glace']
};

// ×2 si super efficace, ×0,5 si le défenseur résiste, ×1 sinon
export function multiplicateur(typeAttaque, typeDefense) {
  if ((FORCES[typeAttaque] || []).includes(typeDefense)) return 2;
  if ((FORCES[typeDefense] || []).includes(typeAttaque)) return 0.5;
  return 1;
}

const ATTAQUES_SPECIALES = {
  'Feu': 'Boule de feu', 'Eau': 'Vague', 'Plante': 'Tempête de feuilles',
  'Roche': 'Avalanche', 'Électrique': 'Éclair', 'Glace': 'Givre',
  'Spectre': 'Cauchemar', 'Légendaire': 'Aurore'
};

// --- Éléments de la page ---
const el = (id) => document.getElementById(id);
const vue = el('vue-combat');
const zoneMessage = el('combat-message');
const boutons = [...document.querySelectorAll('#combat-actions button')];

// --- Three.js ---
let scene, camera, renderer;
const animations = [];
let enCours = false;

// --- État du combat ---
let etat = null;
let params = null;     // { equipe, arene, inventaire, onFin }

// ---------------------------------------------------------------------
// Scène 3D de l'arène (créée une seule fois)
// ---------------------------------------------------------------------
function initScene() {
  scene = new THREE.Scene();
  scene.background = new THREE.Color('#9bd3f0');
  scene.fog = new THREE.Fog('#9bd3f0', 12, 30);

  camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100);
  camera.position.set(-1.5, 3.2, 7.5);
  camera.lookAt(0.3, 0.6, 0);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(devicePixelRatio);
  el('combat-scene').appendChild(renderer.domElement);

  scene.add(new THREE.HemisphereLight('#ffffff', '#88aa66', 1.5));
  const soleil = new THREE.DirectionalLight('#ffffff', 2);
  soleil.position.set(4, 8, 6);
  scene.add(soleil);

  // Sol de l'arène : un grand disque + des cercles blancs
  const sol = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 7, 0.2, 64),
    new THREE.MeshStandardMaterial({ color: '#d9c38a' })
  );
  sol.position.y = -0.1;
  scene.add(sol);
  for (const r of [1.2, 4.5]) {
    const cercle = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.05, 8, 64),
      new THREE.MeshBasicMaterial({ color: 'white' })
    );
    cercle.rotation.x = Math.PI / 2;
    cercle.position.y = 0.01;
    scene.add(cercle);
  }
  // Herbe autour
  const herbe = new THREE.Mesh(
    new THREE.CircleGeometry(40, 32),
    new THREE.MeshStandardMaterial({ color: '#7cb342' })
  );
  herbe.rotation.x = -Math.PI / 2;
  herbe.position.y = -0.15;
  scene.add(herbe);

  renderer.setAnimationLoop(boucle);
  window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
}

function animer(duree, maj, fin) {
  animations.push({ debut: performance.now(), duree, maj, fin });
}

function attendre(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function boucle(temps) {
  if (!enCours) return;
  const maintenant = performance.now();
  for (let i = animations.length - 1; i >= 0; i--) {
    const a = animations[i];
    const t = Math.min(1, (maintenant - a.debut) / a.duree);
    a.maj(t);
    if (t >= 1) { animations.splice(i, 1); if (a.fin) a.fin(); }
  }
  // Petit mouvement de respiration des combattants
  const s = temps / 1000;
  for (const c of [etat?.joueur, etat?.adversaire]) {
    if (c && c.modele && !c.ko) c.modele.position.y = Math.abs(Math.sin(s * 2.5 + c.phase)) * 0.08;
  }
  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------
// Démarrer un combat
// ---------------------------------------------------------------------
export function demarrerCombat(parametres) {
  params = parametres;
  if (!scene) initScene();

  const champion = especeParId(params.arene.champion.espece);
  const niveau = params.arene.champion.niveau;
  const stats = statsDe(niveau);

  etat = {
    joueur: null,
    adversaire: {
      espece: champion,
      niveau,
      pvMax: Math.round(stats.pvMax * 1.5),       // un champion est plus résistant
      pv: Math.round(stats.pvMax * 1.5),
      attaque: stats.attaque,
      phase: 0
    },
    ko: new Set(),            // créatures du joueur K.O.
    participants: new Set(),  // créatures du joueur qui ont combattu (gagnent de l'XP)
    recharge: 0,              // tours avant de pouvoir refaire l'attaque spéciale
    occupe: false
  };

  // Le champion entre en scène
  const modele = creerModele(champion, niveau);
  modele.scale.multiplyScalar(1.3);
  modele.position.set(1.8, 0, -1.8);
  orienter(modele, new THREE.Vector3(-1.8, 0, 1.8));
  scene.add(modele);
  etat.adversaire.modele = modele;

  vue.classList.add('actif');
  enCours = true;
  el('combat-fin').classList.remove('visible');
  ecrireBarre('adversaire', etat.adversaire);
  ecrireMessage(`Arène ${params.arene.nom} : le champion ${champion.nom} Niv. ${niveau} te défie !`);
  afficherChoix();
}

function orienter(modele, cible) {
  modele.rotation.y = Math.atan2(cible.x - modele.position.x, cible.z - modele.position.z);
}

// ---------------------------------------------------------------------
// Choix de la créature du joueur
// ---------------------------------------------------------------------
function afficherChoix() {
  const liste = el('combat-choix-liste');
  liste.innerHTML = '';
  const disponibles = params.equipe
    .filter(c => !etat.ko.has(c.id))
    .sort((a, b) => b.niveau - a.niveau);

  for (const c of disponibles) {
    const e = especeParId(c.espece);
    const mult = multiplicateur(e.type, etat.adversaire.espece.type);
    const conseil = mult > 1 ? '<em class="bon">super efficace</em>' : mult < 1 ? '<em class="mauvais">peu efficace</em>' : '';
    const bouton = document.createElement('button');
    bouton.className = 'choix-creature';
    bouton.innerHTML = `<span class="pastille" style="background:${e.couleur}">${e.emoji}</span>
                        ${e.nom} Niv. ${c.niveau} ${conseil}`;
    bouton.onclick = () => envoyer(c);
    liste.appendChild(bouton);
  }
  el('combat-choix').classList.add('visible');
  activerBoutons(false);
}

function envoyer(creature) {
  el('combat-choix').classList.remove('visible');
  const espece = especeParId(creature.espece);
  const stats = statsDe(creature.niveau);

  if (etat.joueur && etat.joueur.modele) scene.remove(etat.joueur.modele);

  const modele = creerModele(espece, creature.niveau);
  modele.position.set(-1.8, 0, 1.8);
  orienter(modele, etat.adversaire.modele.position);
  scene.add(modele);

  // Entrée en scène : la créature grandit
  const taille = modele.scale.x;
  animer(400, (t) => modele.scale.setScalar(taille * t));

  etat.joueur = {
    id: creature.id, espece, niveau: creature.niveau,
    pvMax: stats.pvMax, pv: stats.pvMax, attaque: stats.attaque,
    modele, phase: 1.5
  };
  etat.participants.add(creature.id);
  etat.recharge = 0;

  el('nom-special').textContent = ATTAQUES_SPECIALES[espece.type];
  ecrireBarre('joueur', etat.joueur);
  ecrireMessage(`Vas-y ${espece.nom} ! Que dois-tu faire ?`);
  activerBoutons(true);
}

// ---------------------------------------------------------------------
// Tour de jeu
// ---------------------------------------------------------------------
async function action(type) {
  if (etat.occupe) return;
  etat.occupe = true;
  activerBoutons(false);

  const j = etat.joueur;
  const a = etat.adversaire;

  if (type === 'fuir') {
    ecrireMessage('Tu prends la fuite…');
    await attendre(800);
    terminer(false, true);
    return;
  }

  if (type === 'potion') {
    params.inventaire.potions--;
    const soin = Math.round(j.pvMax * 0.5);
    j.pv = Math.min(j.pvMax, j.pv + soin);
    ecrireBarre('joueur', j);
    effetSoin(j.modele);
    ecrireMessage(`Potion utilisée : ${j.espece.nom} récupère ${soin} PV !`);
    await attendre(1000);
  } else {
    await attaquer(j, a, type === 'special');
    if (type === 'special') etat.recharge = 2;
  }

  // Le champion est-il K.O. ?
  if (a.pv <= 0) {
    await animerKO(a);
    terminer(true);
    return;
  }

  // Tour de l'adversaire : 30 % de chances d'utiliser son attaque spéciale
  await attendre(400);
  await attaquer(a, j, Math.random() < 0.3);

  if (j.pv <= 0) {
    await animerKO(j);
    etat.ko.add(j.id);
    const reste = params.equipe.some(c => !etat.ko.has(c.id));
    if (reste) {
      ecrireMessage(`${j.espece.nom} est K.O. ! Choisis une autre créature.`);
      etat.occupe = false;
      afficherChoix();
    } else {
      terminer(false);
    }
    return;
  }

  if (etat.recharge > 0) etat.recharge--;
  etat.occupe = false;
  ecrireMessage(`Que doit faire ${j.espece.nom} ?`);
  activerBoutons(true);
}

// Une attaque : élan vers l'adversaire, calcul des dégâts, effets
function attaquer(att, def, special) {
  return new Promise((resolve) => {
    const nomAttaque = special ? ATTAQUES_SPECIALES[att.espece.type] : 'Charge';
    ecrireMessage(`${att.espece.nom} utilise ${nomAttaque} !`);

    const touche = !special || Math.random() < 0.8;          // l'attaque spéciale peut rater
    const mult = special ? multiplicateur(att.espece.type, def.espece.type) : 1;
    const puissance = special ? 1.6 : 1;
    const degats = Math.max(1, Math.round(att.attaque * puissance * mult * (0.85 + Math.random() * 0.15)));

    // L'attaquant s'élance vers le défenseur puis revient
    const depart = att.modele.position.clone();
    const elan = def.modele.position.clone().sub(depart).multiplyScalar(0.4);
    elan.y = 0;
    animer(300, (t) => {
      const k = Math.sin(t * Math.PI);
      att.modele.position.x = depart.x + elan.x * k;
      att.modele.position.z = depart.z + elan.z * k;
    }, async () => {
      if (!touche) {
        ecrireMessage(`${att.espece.nom} rate son attaque !`);
        await attendre(900);
        resolve();
        return;
      }
      if (special) particules(def.modele.position, att.espece.couleur);
      def.pv = Math.max(0, def.pv - degats);
      ecrireBarre(def === etat.joueur ? 'joueur' : 'adversaire', def);
      secouer(def.modele);
      degatsFlottants(def.modele, degats, mult);
      if (navigator.vibrate) navigator.vibrate(special ? 120 : 40);
      if (mult > 1) ecrireMessage("C'est super efficace !");
      if (mult < 1) ecrireMessage("Ce n'est pas très efficace…");
      await attendre(1000);
      resolve();
    });
  });
}

// ---------------------------------------------------------------------
// Effets visuels
// ---------------------------------------------------------------------
function secouer(modele) {
  const x0 = modele.position.x;
  animer(400, (t) => {
    modele.position.x = x0 + Math.sin(t * Math.PI * 8) * 0.15 * (1 - t);
    modele.visible = Math.floor(t * 10) % 2 === 0 || t > 0.9;     // clignote
  });
}

// Explosion de particules de la couleur du type
function particules(position, couleur) {
  const nb = 80;
  const positions = new Float32Array(nb * 3);
  const vitesses = [];
  for (let i = 0; i < nb; i++) {
    positions[i * 3] = position.x;
    positions[i * 3 + 1] = position.y + 0.7;
    positions[i * 3 + 2] = position.z;
    vitesses.push(new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5)
      .normalize().multiplyScalar(2 + Math.random() * 3));
  }
  const geometrie = new THREE.BufferGeometry();
  geometrie.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const materiau = new THREE.PointsMaterial({ color: couleur, size: 0.15, transparent: true });
  const points = new THREE.Points(geometrie, materiau);
  scene.add(points);

  let precedent = 0;
  animer(800, (t) => {
    const dt = (t - precedent) * 0.8;
    precedent = t;
    for (let i = 0; i < nb; i++) {
      positions[i * 3]     += vitesses[i].x * dt;
      positions[i * 3 + 1] += vitesses[i].y * dt;
      positions[i * 3 + 2] += vitesses[i].z * dt;
    }
    geometrie.attributes.position.needsUpdate = true;
    materiau.opacity = 1 - t;
  }, () => { scene.remove(points); geometrie.dispose(); materiau.dispose(); });
}

function effetSoin(modele) {
  particules(modele.position, '#7CFC00');
}

function animerKO(combattant) {
  return new Promise((resolve) => {
    combattant.ko = true;
    const m = combattant.modele;
    ecrireMessage(`${combattant.espece.nom} est K.O. !`);
    animer(700, (t) => {
      m.rotation.z = t * Math.PI / 2;      // tombe sur le côté
      m.position.y = -t * 0.3;
    }, () => {
      scene.remove(m);
      setTimeout(resolve, 400);
    });
  });
}

// Chiffre de dégâts qui s'envole au-dessus de la créature (en HTML)
function degatsFlottants(modele, degats, mult) {
  const p = modele.position.clone();
  p.y += 1.8;
  p.project(camera);
  const div = document.createElement('div');
  div.className = 'degats' + (mult > 1 ? ' fort' : '');
  div.textContent = `-${degats}`;
  div.style.left = `${(p.x + 1) / 2 * innerWidth}px`;
  div.style.top = `${(1 - p.y) / 2 * innerHeight}px`;
  vue.appendChild(div);
  setTimeout(() => div.remove(), 1200);
}

// ---------------------------------------------------------------------
// Interface HTML
// ---------------------------------------------------------------------
function ecrireBarre(qui, c) {
  const barre = el('pv-' + qui);
  barre.querySelector('.nom').textContent = `${c.espece.emoji} ${c.espece.nom} Niv. ${c.niveau}`;
  barre.querySelector('.chiffres').textContent = `${c.pv} / ${c.pvMax} PV`;
  const ratio = c.pv / c.pvMax;
  const remplissage = barre.querySelector('.remplissage');
  remplissage.style.width = `${ratio * 100}%`;
  remplissage.style.background = ratio > 0.5 ? '#4caf50' : ratio > 0.2 ? '#ffb300' : '#e53935';
}

function ecrireMessage(texte) {
  zoneMessage.textContent = texte;
}

function activerBoutons(actifs) {
  for (const b of boutons) {
    let ok = actifs;
    if (b.dataset.action === 'special' && etat.recharge > 0) ok = false;
    if (b.dataset.action === 'potion' && params.inventaire.potions <= 0) ok = false;
    b.disabled = !ok;
  }
  el('nb-potions').textContent = params.inventaire.potions;
  el('recharge').textContent = etat.recharge > 0 ? ` (${etat.recharge})` : '';
}

// ---------------------------------------------------------------------
// Fin du combat
// ---------------------------------------------------------------------
function terminer(victoire, fuite = false) {
  activerBoutons(false);
  const titre = el('combat-fin-titre');
  const texte = el('combat-fin-texte');
  const champion = etat.adversaire.espece;

  if (victoire) {
    titre.textContent = '🏆 Victoire !';
    texte.textContent = `Tu as battu ${champion.nom}, le champion de l'arène ${params.arene.nom} !`;
  } else if (fuite) {
    titre.textContent = '🏃 Fuite';
    texte.textContent = 'Reviens quand tu seras plus fort !';
  } else {
    titre.textContent = '💀 Défaite';
    texte.textContent = `${champion.nom} est trop fort… Capture et entraîne d'autres créatures !`;
  }
  el('combat-fin').classList.add('visible');

  el('combat-continuer').onclick = () => {
    nettoyer();
    params.onFin({
      victoire,
      fuite,
      participants: [...etat.participants],
      niveauChampion: etat.adversaire.niveau
    });
  };
}

function nettoyer() {
  for (const c of [etat.joueur, etat.adversaire]) {
    if (c && c.modele) scene.remove(c.modele);
  }
  animations.length = 0;
  enCours = false;
  vue.classList.remove('actif');
  el('combat-fin').classList.remove('visible');
  el('combat-choix').classList.remove('visible');
}

// Boutons d'action
for (const b of boutons) {
  b.addEventListener('click', () => action(b.dataset.action));
}
el('combat-annuler').addEventListener('click', () => {
  el('combat-choix').classList.remove('visible');
  if (!etat.joueur) {
    // Pas encore commencé : on repart sans combattre
    nettoyer();
    params.onFin({ victoire: false, fuite: true, participants: [], niveauChampion: 0 });
  } else {
    terminer(false, true);     // après un K.O. : on abandonne le combat
  }
});
