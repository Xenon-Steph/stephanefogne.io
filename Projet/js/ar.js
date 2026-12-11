/* =====================================================================
   ar.js - Vue caméra en réalité augmentée (Three.js)
   ---------------------------------------------------------------------
   Repère (le joueur est toujours en 0,0,0) :
     +X = Est      -Z = Nord      +Y = haut
   La caméra Three.js regarde vers -Z => cap 0° = elle regarde le Nord.
   ===================================================================== */
import * as THREE from 'three';
import { versLocal, distanceMetres } from './geo.js';
import { creerModele, creerBall, especeParId } from './creatures.js';

// On n'affiche que les créatures à moins de DISTANCE_VISIBLE mètres.
// Les plus lointaines sont ramenées à DISTANCE_AFFICHAGE_MAX pour rester visibles.
const DISTANCE_VISIBLE = 200;
const DISTANCE_AFFICHAGE_MAX = 15;
const DISTANCE_AFFICHAGE_MIN = 3;
const LISSAGE = 0.1;

let scene, camera, renderer, video, conteneur;
let actif = false;                 // on ne dessine que si la vue caméra est affichée
let capteursDemarres = false;

let capCible = 0, capLisse = 0;    // cap en degrés (0 = Nord, 90 = Est)
let inclinaison = 0;               // regarder en haut / en bas, en degrés
let boussoleActive = false;        // false sur PC : on tourne alors à la souris

const modeles = new Map();         // id de la créature -> modèle 3D
const animations = [];             // petites animations en cours
let surTouche = null;              // fonction appelée quand on touche une créature

// ---------------------------------------------------------------------
// Initialisation de la scène
// ---------------------------------------------------------------------
export function initAR(elementConteneur, elementVideo, callbackTouche) {
  conteneur = elementConteneur;
  video = elementVideo;
  surTouche = callbackTouche;

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 500);
  camera.position.set(0, 1.5, 0);     // hauteur des yeux
  camera.rotation.order = 'YXZ';      // d'abord le cap, puis l'inclinaison

  // alpha: true => fond transparent, on voit la vidéo derrière
  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(devicePixelRatio);
  conteneur.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 1.2));
  const soleil = new THREE.DirectionalLight(0xffffff, 2);
  soleil.position.set(5, 10, 5);
  scene.add(soleil);

  ecouterSouris(renderer.domElement);
  renderer.setAnimationLoop(boucle);

  window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
}

export function setActif(valeur) {
  actif = valeur;
}

export function getCap() {
  return capLisse;
}

export function boussoleDisponible() {
  return boussoleActive;
}

// ---------------------------------------------------------------------
// Caméra du téléphone + boussole (à lancer après un clic de l'utilisateur)
// ---------------------------------------------------------------------
export async function demarrerCapteurs() {
  if (capteursDemarres) return;
  capteursDemarres = true;

  // a) Boussole : sur iPhone il faut demander la permission EN PREMIER,
  //    tant qu'on est encore "dans" le clic de l'utilisateur
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { await DeviceOrientationEvent.requestPermission(); } catch (e) { /* refusé */ }
  }
  // b) Flux vidéo de la caméra arrière
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false
    });
  } catch (e) {
    // Pas de caméra (PC) ou refus : on garde un fond de ciel en CSS
    conteneur.parentElement.classList.add('sans-camera');
  }

  if ('ondeviceorientationabsolute' in window) {
    window.addEventListener('deviceorientationabsolute', surOrientation, true);  // Android
  } else {
    window.addEventListener('deviceorientation', surOrientation, true);          // iPhone
  }
}

function surOrientation(event) {
  const angleEcran = (screen.orientation && screen.orientation.angle) || 0;

  if (event.webkitCompassHeading !== undefined) {
    capCible = event.webkitCompassHeading + angleEcran;           // iPhone
  } else if (event.alpha !== null) {
    capCible = 360 - (event.alpha - angleEcran);                  // Android
  } else {
    return;                                                       // PC : pas de boussole
  }
  boussoleActive = true;

  // beta = 90° quand on tient le téléphone bien droit
  if (event.beta !== null && angleEcran === 0) {
    inclinaison = THREE.MathUtils.clamp(event.beta - 90, -80, 80);
  }
}

// ---------------------------------------------------------------------
// Souris / doigt : glisser = tourner (si pas de boussole), toucher = capturer
// ---------------------------------------------------------------------
function ecouterSouris(canvas) {
  let depart = null;

  canvas.addEventListener('pointerdown', (e) => {
    depart = { x: e.clientX, y: e.clientY, cap: capCible, incl: inclinaison };
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!depart || boussoleActive) return;
    const dx = e.clientX - depart.x;
    const dy = e.clientY - depart.y;
    capCible = (depart.cap - dx * 0.2 + 360) % 360;
    inclinaison = THREE.MathUtils.clamp(depart.incl + dy * 0.2, -60, 60);
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!depart) return;
    const deplacement = Math.hypot(e.clientX - depart.x, e.clientY - depart.y);
    depart = null;
    if (deplacement < 8) toucher(e, canvas);    // petit mouvement = un "tap"
  });
}

// Raycasting : on lance un rayon depuis la caméra à travers le point touché
// et on regarde quel objet 3D il rencontre en premier.
const raycaster = new THREE.Raycaster();
const pointeur = new THREE.Vector2();

function toucher(e, canvas) {
  const rect = canvas.getBoundingClientRect();
  pointeur.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  pointeur.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointeur, camera);

  const touches = raycaster.intersectObjects([...modeles.values()], true);
  if (touches.length === 0) return;

  // L'objet touché est une partie du modèle (un œil, une oreille…) :
  // on remonte jusqu'au groupe qui porte l'id de la créature.
  let objet = touches[0].object;
  while (objet && !objet.userData.idCreature) objet = objet.parent;
  if (objet && surTouche) surTouche(objet.userData.idCreature);
}

// ---------------------------------------------------------------------
// Placer les créatures autour du joueur
// ---------------------------------------------------------------------
export function majCreatures(maPosition, creatures) {
  if (!scene || !maPosition) return;

  // 1) Retirer les modèles des créatures qui n'existent plus
  const ids = new Set(creatures.map(c => c.id));
  for (const [id, modele] of modeles) {
    if (!ids.has(id)) {
      scene.remove(modele);
      modeles.delete(id);
    }
  }

  // 2) Créer / déplacer les autres
  for (const c of creatures) {
    const d = distanceMetres(maPosition.lat, maPosition.lon, c.lat, c.lon);

    if (d > DISTANCE_VISIBLE) {
      if (modeles.has(c.id)) { scene.remove(modeles.get(c.id)); modeles.delete(c.id); }
      continue;
    }

    let modele = modeles.get(c.id);
    if (!modele) {
      modele = creerModele(especeParId(c.espece));
      modele.userData.idCreature = c.id;
      modele.userData.phase = Math.random() * 10;   // pour qu'ils ne sautillent pas tous ensemble
      modele.userData.saut = 0;
      modeles.set(c.id, modele);
      scene.add(modele);
    }

    // Position réelle (Est, Nord) puis ramenée entre 3 m et 15 m
    const { est, nord } = versLocal(maPosition.lat, maPosition.lon, c.lat, c.lon);
    const dAffichee = THREE.MathUtils.clamp(d, DISTANCE_AFFICHAGE_MIN, DISTANCE_AFFICHAGE_MAX);
    const k = d > 0 ? dAffichee / d : 0;
    modele.position.set(est * k, 0, -nord * k);
  }
}

// ---------------------------------------------------------------------
// Animation de capture : la GéoBall vole vers la créature
// ---------------------------------------------------------------------
function animer(duree, maj, fin) {
  animations.push({ debut: performance.now(), duree, maj, fin });
}

export function lancerBall(idCreature, reussite, quandFini) {
  const cible = modeles.get(idCreature);
  if (!cible) { quandFini(); return; }

  const ball = creerBall();
  scene.add(ball);

  // Départ : en bas de l'écran, devant la caméra
  const depart = new THREE.Vector3(0, -0.4, -0.8).applyMatrix4(camera.matrixWorld);
  const arrivee = cible.position.clone().add(new THREE.Vector3(0, 0.7, 0));

  // 1) Vol en cloche (lerp + sinus pour la hauteur)
  animer(700, (t) => {
    ball.position.lerpVectors(depart, arrivee, t);
    ball.position.y += Math.sin(t * Math.PI) * 1.5;
    ball.rotation.x += 0.3;
  }, () => {
    if (reussite) {
      // 2a) La créature rétrécit et "entre" dans la ball, qui tremble puis disparaît
      animer(500, (t) => cible.scale.setScalar(1 - t), () => {
        animer(900, (t) => { ball.rotation.z = Math.sin(t * Math.PI * 6) * 0.5; }, () => {
          scene.remove(ball);
          quandFini();
        });
      });
    } else {
      // 2b) Raté : la ball disparaît et la créature fait un bond
      scene.remove(ball);
      animer(500, (t) => { cible.userData.saut = Math.sin(t * Math.PI) * 0.8; }, quandFini);
    }
  });
}

// ---------------------------------------------------------------------
// Boucle d'animation
// ---------------------------------------------------------------------
function boucle(temps) {
  if (!actif) return;     // vue caméra cachée : on économise la batterie

  // Lissage du cap en gérant le passage 359° -> 0°
  let delta = capCible - capLisse;
  if (Math.abs(delta) > 180) delta -= Math.sign(delta) * 360;
  capLisse = (capLisse + delta * LISSAGE + 360) % 360;

  // Tourner vers la droite (cap qui augmente) = rotation négative autour de Y
  camera.rotation.y = THREE.MathUtils.degToRad(-capLisse);
  camera.rotation.x = THREE.MathUtils.degToRad(inclinaison);

  // Animations en cours
  const maintenant = performance.now();
  for (let i = animations.length - 1; i >= 0; i--) {
    const a = animations[i];
    const t = Math.min(1, (maintenant - a.debut) / a.duree);
    a.maj(t);
    if (t >= 1) {
      animations.splice(i, 1);
      if (a.fin) a.fin();
    }
  }

  // Les créatures sautillent et regardent le joueur
  const s = temps / 1000;
  for (const modele of modeles.values()) {
    modele.position.y = Math.abs(Math.sin(s * 3 + modele.userData.phase)) * 0.15 + modele.userData.saut;
    modele.rotation.y = Math.atan2(camera.position.x - modele.position.x,
                                   camera.position.z - modele.position.z);
  }

  renderer.render(scene, camera);
}
