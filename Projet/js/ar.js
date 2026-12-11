/* =====================================================================
   ar.js - Vue caméra en réalité augmentée (Three.js)
   ---------------------------------------------------------------------
   Repère (le joueur est toujours en 0,0,0) :
     +X = Est      -Z = Nord      +Y = haut
   La caméra Three.js regarde vers -Z => cap 0° = elle regarde le Nord.

   Contrôles :
     - glisser la GéoBall (en bas de l'écran) vers le haut = la lancer
     - toucher une créature = voir ses infos
     - sur PC (pas de boussole) : glisser ailleurs = tourner la vue
   ===================================================================== */
import * as THREE from 'three';
import { versLocal, distanceMetres, formaterDistance } from './geo.js';
import { creerModele, creerBall, especeParId } from './creatures.js';

const DISTANCE_VISIBLE = 200;        // on ne montre que les créatures à moins de 200 m
const DISTANCE_AFFICHAGE_MAX = 15;   // les lointaines sont ramenées à 15 m pour rester visibles
const DISTANCE_AFFICHAGE_MIN = 4;
const LISSAGE = 0.1;
const GRAVITE = 9.8;                 // m/s²
const RAYON_TOUCHE = 0.8;            // distance ball <-> créature pour toucher (m)
const POSITION_BALL = new THREE.Vector3(0, -0.32, -0.9);   // dans la main, devant la caméra

let scene, camera, renderer, video, conteneur;
let actif = false;
let capteursDemarres = false;

let capCible = 0, capLisse = 0;
let inclinaison = 0;
let boussoleActive = false;

const modeles = new Map();           // id de la créature -> modèle 3D
const animations = [];
let ballMain = null;                 // la GéoBall "dans la main"
let ballEnVol = null;                // { mesh, vitesse, temps }
const horloge = new THREE.Clock();

// Fonctions fournies par main.js
let callbacks = {
  peutLancer: () => true,            // reste-t-il des GéoBalls ? (et en retire une)
  surImpact: () => {},               // (idCreature, precision, ball) la ball a touché
  surRate: () => {},                 // la ball est tombée par terre
  surInfo: () => {}                  // (idCreature) on a touché la créature du doigt
};

// ---------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------
export function initAR(elementConteneur, elementVideo, fonctions) {
  conteneur = elementConteneur;
  video = elementVideo;
  callbacks = { ...callbacks, ...fonctions };

  scene = new THREE.Scene();

  camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.05, 500);
  camera.position.set(0, 1.5, 0);
  camera.rotation.order = 'YXZ';
  scene.add(camera);                 // nécessaire pour que la ball "dans la main" soit dessinée

  renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(devicePixelRatio);
  conteneur.appendChild(renderer.domElement);

  scene.add(new THREE.AmbientLight(0xffffff, 1.2));
  const soleil = new THREE.DirectionalLight(0xffffff, 2);
  soleil.position.set(5, 10, 5);
  scene.add(soleil);

  // La GéoBall dans la main, accrochée à la caméra : elle suit le regard
  ballMain = creerBall();
  ballMain.scale.setScalar(0.9);
  ballMain.position.copy(POSITION_BALL);
  camera.add(ballMain);

  ecouterDoigt(renderer.domElement);
  renderer.setAnimationLoop(boucle);

  window.addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
}

export function setActif(valeur) { actif = valeur; }
export function getCap() { return capLisse; }
export function afficherBallMain(visible) { if (ballMain && !ballEnVol) ballMain.visible = visible; }

// ---------------------------------------------------------------------
// Caméra du téléphone + boussole (après un clic de l'utilisateur)
// ---------------------------------------------------------------------
export async function demarrerCapteurs() {
  if (capteursDemarres) return;
  capteursDemarres = true;

  // a) Boussole : sur iPhone, demander la permission EN PREMIER (encore "dans" le clic)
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
    conteneur.parentElement.classList.add('sans-camera');   // PC : fond de ciel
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
    capCible = event.webkitCompassHeading + angleEcran;
  } else if (event.alpha !== null) {
    capCible = 360 - (event.alpha - angleEcran);
  } else {
    return;
  }
  boussoleActive = true;
  if (event.beta !== null && angleEcran === 0) {
    inclinaison = THREE.MathUtils.clamp(event.beta - 90, -80, 80);
  }
}

// ---------------------------------------------------------------------
// Gestion du doigt / de la souris
// ---------------------------------------------------------------------
function versNDC(e, canvas) {
  // Coordonnées de l'écran -> coordonnées "NDC" de Three.js (-1 à +1)
  const rect = canvas.getBoundingClientRect();
  return new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
}

function doigtSurLaBall(e, canvas) {
  if (!ballMain.visible || ballEnVol) return false;
  const p = new THREE.Vector3();
  ballMain.getWorldPosition(p);
  p.project(camera);                               // position de la ball à l'écran (NDC)
  const rect = canvas.getBoundingClientRect();
  const bx = (p.x + 1) / 2 * rect.width + rect.left;
  const by = (1 - p.y) / 2 * rect.height + rect.top;
  return Math.hypot(e.clientX - bx, e.clientY - by) < 70;   // 70 px autour de la ball
}

function ecouterDoigt(canvas) {
  let mode = null;            // 'lancer' ou 'tourner'
  let depart = null;
  let points = [];            // positions récentes du doigt (pour la vitesse du lancer)

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    depart = { x: e.clientX, y: e.clientY, cap: capCible, incl: inclinaison };
    points = [{ x: e.clientX, y: e.clientY, t: performance.now() }];
    mode = doigtSurLaBall(e, canvas) ? 'lancer' : 'tourner';
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!depart) return;
    if (mode === 'lancer') {
      points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      // La ball suit le doigt (à 0,9 m devant la caméra)
      const ndc = versNDC(e, canvas);
      const demiHauteur = 0.9 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      ballMain.position.set(ndc.x * demiHauteur * camera.aspect, ndc.y * demiHauteur, -0.9);
    } else if (!boussoleActive) {
      const dx = e.clientX - depart.x;
      const dy = e.clientY - depart.y;
      capCible = (depart.cap - dx * 0.2 + 360) % 360;
      inclinaison = THREE.MathUtils.clamp(depart.incl + dy * 0.2, -60, 60);
    }
  });

  canvas.addEventListener('pointerup', (e) => {
    if (!depart) return;
    const deplacement = Math.hypot(e.clientX - depart.x, e.clientY - depart.y);

    if (mode === 'lancer') {
      points.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      lancer(points);
    } else if (deplacement < 8) {
      toucherCreature(e, canvas);       // simple "tap" : infos de la créature
    }
    depart = null;
    mode = null;
  });
}

// Tap sur une créature (raycasting : rayon depuis la caméra à travers le doigt)
const raycaster = new THREE.Raycaster();
function toucherCreature(e, canvas) {
  raycaster.setFromCamera(versNDC(e, canvas), camera);
  const touches = raycaster.intersectObjects([...modeles.values()], true);
  if (touches.length === 0) return;
  let objet = touches[0].object;
  while (objet && !objet.userData.idCreature) objet = objet.parent;
  if (objet) callbacks.surInfo(objet.userData.idCreature);
}

// ---------------------------------------------------------------------
// Le lancer : vitesse du doigt -> vitesse de la ball, puis physique (gravité)
// ---------------------------------------------------------------------
function lancer(points) {
  // Vitesse du doigt sur les 100 dernières ms
  const fin = points[points.length - 1];
  let debut = points[0];
  for (const p of points) if (fin.t - p.t <= 100) { debut = p; break; }
  const dt = Math.max(fin.t - debut.t, 16);
  const vx = (fin.x - debut.x) / dt;             // pixels / ms
  const vy = (fin.y - debut.y) / dt;             // négatif = vers le haut

  // Vitesse en "hauteurs d'écran par seconde" : même ressenti sur tous les écrans
  const vitesseEcran = (-vy / innerHeight) * 1000;
  if (vitesseEcran < 0.8 || !callbacks.peutLancer()) {
    ballMain.position.copy(POSITION_BALL);       // pas un vrai lancer, ou plus de balls
    return;
  }

  // Puissance (m/s) et direction
  const puissance = THREE.MathUtils.clamp(3 + vitesseEcran * 3.5, 5, 22);
  const deviation = THREE.MathUtils.clamp(Math.atan2(vx, -vy), -0.6, 0.6);   // droite / gauche
  const lacet = camera.rotation.y - deviation;
  const tangage = camera.rotation.x + 0.35;      // on lance un peu vers le haut (≈ 20°)

  const direction = new THREE.Vector3(
    -Math.sin(lacet) * Math.cos(tangage),
     Math.sin(tangage),
    -Math.cos(lacet) * Math.cos(tangage)
  );

  // La ball quitte la main et devient un objet de la scène
  const mesh = creerBall();
  ballMain.getWorldPosition(mesh.position);
  scene.add(mesh);
  ballEnVol = { mesh, vitesse: direction.multiplyScalar(puissance), temps: 0 };

  ballMain.visible = false;
  ballMain.position.copy(POSITION_BALL);
}

function majBallEnVol(dt) {
  if (!ballEnVol) return;
  const b = ballEnVol;
  b.temps += dt;
  b.vitesse.y -= GRAVITE * dt;                                 // la gravité
  b.mesh.position.addScaledVector(b.vitesse, dt);              // position += vitesse × dt
  b.mesh.rotation.x -= 15 * dt;                                // la ball tourne sur elle-même

  // A-t-on touché une créature ?
  for (const [id, modele] of modeles) {
    const taille = modele.userData.taille;
    const centre = modele.position.clone();
    centre.y += 0.6 * taille;
    const ecart = b.mesh.position.distanceTo(centre);
    if (ecart < RAYON_TOUCHE * taille) {
      const precision = 1 - ecart / (RAYON_TOUCHE * taille);   // 1 = pile au centre
      const mesh = b.mesh;
      ballEnVol = null;
      callbacks.surImpact(id, precision, mesh);
      return;
    }
  }

  // Tombée par terre ou partie trop loin : raté
  if (b.mesh.position.y < 0 || b.temps > 3) {
    const mesh = b.mesh;
    ballEnVol = null;
    animer(400, (t) => mesh.scale.setScalar(1 - t), () => scene.remove(mesh));
    callbacks.surRate();
    remettreBall();
  }
}

function remettreBall() {
  setTimeout(() => { if (ballMain && !ballEnVol) ballMain.visible = true; }, 400);
}

// ---------------------------------------------------------------------
// Animations (appelées par main.js après un impact)
// ---------------------------------------------------------------------
function animer(duree, maj, fin) {
  animations.push({ debut: performance.now(), duree, maj, fin });
}

export function animerCapture(idCreature, ball, reussite, quandFini) {
  const cible = modeles.get(idCreature);
  if (!cible) { scene.remove(ball); remettreBall(); quandFini(); return; }
  const tailleDepart = cible.userData.taille;

  // 1) La créature est aspirée dans la ball
  animer(400, (t) => cible.scale.setScalar(tailleDepart * (1 - t)), () => {
    // 2) La ball tombe au sol…
    const y0 = ball.position.y;
    animer(300, (t) => { ball.position.y = y0 * (1 - t) + 0.12 * t; }, () => {
      // 3) …et tremble trois fois (suspense !)
      animer(1500, (t) => { ball.rotation.z = Math.sin(t * Math.PI * 6) * 0.5; }, () => {
        if (reussite) {
          animer(300, (t) => ball.scale.setScalar(1 + t * 0.5), () => {
            scene.remove(ball);
            remettreBall();
            quandFini();
          });
        } else {
          // Elle s'échappe : la ball disparaît et la créature réapparaît en sautant
          scene.remove(ball);
          animer(300, (t) => cible.scale.setScalar(tailleDepart * t), () => {
            animer(400, (t) => { cible.userData.saut = Math.sin(t * Math.PI) * 0.8; }, () => {
              remettreBall();
              quandFini();
            });
          });
        }
      });
    });
  });
}

// La ball rebondit sur une créature trop loin (pas capturable)
export function rebond(ball) {
  const v = new THREE.Vector3(0, 2, 2);
  animer(500, (t) => {
    ball.position.addScaledVector(v, 0.016);
    ball.scale.setScalar(1 - t);
  }, () => scene.remove(ball));
  remettreBall();
}

// ---------------------------------------------------------------------
// Étiquette "Niv. 7 · 12 m" au-dessus des créatures
// ---------------------------------------------------------------------
function creerEtiquette() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas), depthTest: false
  }));
  sprite.scale.set(1.2, 0.3, 1);
  sprite.userData.canvas = canvas;
  sprite.userData.texte = '';
  return sprite;
}

function ecrireEtiquette(sprite, texte, couleur) {
  const cle = texte + couleur;
  if (sprite.userData.texte === cle) return;       // inutile de redessiner
  sprite.userData.texte = cle;
  const ctx = sprite.userData.canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 64);
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = couleur;
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, 128, 33);
  sprite.material.map.needsUpdate = true;
}

// ---------------------------------------------------------------------
// Placer les créatures autour du joueur
// ---------------------------------------------------------------------
export function majCreatures(maPosition, creatures, portee) {
  if (!scene || !maPosition) return;

  const ids = new Set(creatures.map(c => c.id));
  for (const [id, modele] of modeles) {
    if (!ids.has(id)) { scene.remove(modele); modeles.delete(id); }
  }

  for (const c of creatures) {
    const d = distanceMetres(maPosition.lat, maPosition.lon, c.lat, c.lon);
    if (d > DISTANCE_VISIBLE) {
      if (modeles.has(c.id)) { scene.remove(modeles.get(c.id)); modeles.delete(c.id); }
      continue;
    }

    let modele = modeles.get(c.id);
    if (!modele) {
      modele = creerModele(especeParId(c.espece), c.niveau);
      modele.userData.idCreature = c.id;
      modele.userData.phase = Math.random() * 10;
      modele.userData.saut = 0;
      modele.userData.etiquette = creerEtiquette();
      modele.userData.etiquette.position.y = 1.75;
      modele.add(modele.userData.etiquette);
      modeles.set(c.id, modele);
      scene.add(modele);
    }

    const { est, nord } = versLocal(maPosition.lat, maPosition.lon, c.lat, c.lon);
    const dAffichee = THREE.MathUtils.clamp(d, DISTANCE_AFFICHAGE_MIN, DISTANCE_AFFICHAGE_MAX);
    const k = d > 0 ? dAffichee / d : 0;
    modele.position.x = est * k;
    modele.position.z = -nord * k;

    // Vert = capturable, blanc = trop loin
    ecrireEtiquette(modele.userData.etiquette,
      `Niv. ${c.niveau} · ${formaterDistance(d)}`,
      d <= portee ? '#7CFC00' : 'white');
  }
}

// ---------------------------------------------------------------------
// Boucle d'animation
// ---------------------------------------------------------------------
function boucle(temps) {
  const dt = Math.min(horloge.getDelta(), 0.05);
  if (!actif) return;

  let delta = capCible - capLisse;
  if (Math.abs(delta) > 180) delta -= Math.sign(delta) * 360;
  capLisse = (capLisse + delta * LISSAGE + 360) % 360;
  camera.rotation.y = THREE.MathUtils.degToRad(-capLisse);
  camera.rotation.x = THREE.MathUtils.degToRad(inclinaison);
  camera.updateMatrixWorld();

  majBallEnVol(dt);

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

  const s = temps / 1000;
  for (const modele of modeles.values()) {
    modele.position.y = Math.abs(Math.sin(s * 3 + modele.userData.phase)) * 0.15 + modele.userData.saut;
    modele.rotation.y = Math.atan2(camera.position.x - modele.position.x,
                                   camera.position.z - modele.position.z);
  }
  if (ballMain.visible) ballMain.rotation.y += dt;     // la ball tourne doucement dans la main

  renderer.render(scene, camera);
}
