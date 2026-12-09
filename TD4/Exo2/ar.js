import * as THREE from 'three';

/* =====================================================================
   TD4 - Objets géolocalisés dans la caméra, version Three.js
   ---------------------------------------------------------------------
   Repère utilisé (le téléphone est toujours au centre, en 0,0,0) :
     +X = Est      -Z = Nord      +Y = vers le haut
   Une caméra Three.js regarde vers -Z par défaut => cap 0° = regarde le Nord.
   ===================================================================== */

const info = document.getElementById('info');
const video = document.getElementById('video');
const boutonStart = document.getElementById('start');

// ---------------------------------------------------------------------
// 1. Scène, caméra, rendu (fond transparent pour voir la vidéo derrière)
// ---------------------------------------------------------------------
const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1000);
camera.position.set(0, 1.5, 0);       // hauteur des yeux : 1,5 m
camera.rotation.order = 'YXZ';        // d'abord tourner (cap), puis lever/baisser la tête

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
document.body.appendChild(renderer.domElement);

scene.add(new THREE.AmbientLight(0xffffff, 1.5));
const soleil = new THREE.DirectionalLight(0xffffff, 2);
soleil.position.set(10, 20, 10);
scene.add(soleil);

// ---------------------------------------------------------------------
// 2. Outils : texte en 3D (sprite) et conversion GPS -> mètres
// ---------------------------------------------------------------------

// Crée une étiquette texte qui fait toujours face à la caméra
function creerEtiquette(texte) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(canvas),
    depthTest: false            // toujours visible, même derrière un objet
  }));
  sprite.scale.set(4, 1, 1);
  sprite.userData.canvas = canvas;
  majEtiquette(sprite, texte);
  return sprite;
}

function majEtiquette(sprite, texte) {
  const canvas = sprite.userData.canvas;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texte, canvas.width / 2, canvas.height / 2);
  sprite.material.map.needsUpdate = true;
}

// Distance (en mètres) entre deux points GPS : formule de Haversine (vue au TD1)
function distanceMetres(lat1, lon1, lat2, lon2) {
  const R = 6371000;
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

// Position d'un point GPS par rapport à moi, en mètres (Est, Nord).
// Sur quelques km la Terre est presque plate : 1° de latitude ≈ 111 km,
// 1° de longitude ≈ 111 km × cos(latitude).
function versLocal(maLat, maLon, lat, lon) {
  const est = (lon - maLon) * 111320 * Math.cos(maLat * Math.PI / 180);
  const nord = (lat - maLat) * 110540;
  return new THREE.Vector3(est, 0, -nord);   // Nord = -Z
}

// ---------------------------------------------------------------------
// 3. Les objets
// ---------------------------------------------------------------------

// a) Repères fixes Nord / Est / Sud / Ouest (comme le code du prof)
//    => servent à vérifier que la boussole fonctionne
const reperes = [
  { nom: 'NORD',  pos: [0, 1.5, -10], couleur: 'red' },
  { nom: 'EST',   pos: [10, 1.5, 0],  couleur: 'green' },
  { nom: 'SUD',   pos: [0, 1.5, 10],  couleur: 'blue' },
  { nom: 'OUEST', pos: [-10, 1.5, 0], couleur: 'yellow' },
];
for (const r of reperes) {
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.6, 0.6),
    new THREE.MeshStandardMaterial({ color: r.couleur })
  );
  cube.position.set(...r.pos);
  scene.add(cube);

  const etiquette = creerEtiquette(r.nom);
  etiquette.position.set(r.pos[0], r.pos[1] + 0.8, r.pos[2]);
  scene.add(etiquette);
}

// b) Lieux géolocalisés (lat, lon)  -> objets 3D placés dans leur vraie direction
//    Ajoute / modifie les lieux que tu veux ici
const lieux = [
  { nom: 'Place Masséna',      lat: 43.6975, lon: 7.2707, couleur: 'orange' },
  { nom: 'Colline du Château', lat: 43.6953, lon: 7.2806, couleur: 'purple' },
  { nom: 'Aéroport de Nice',   lat: 43.6584, lon: 7.2159, couleur: 'cyan' },
  { nom: 'Allianz Riviera',    lat: 43.7053, lon: 7.1926, couleur: 'lime' },
];

// Un objet "test" sera ajouté à 15 m au Nord-Est de ta première position GPS,
// pour avoir un objet tout proche, où que tu sois.
let objetTestCree = false;

// Les lieux lointains (plusieurs km) seraient minuscules : on les affiche
// toujours à DISTANCE_AFFICHAGE mètres, dans la bonne direction,
// et on écrit la vraie distance dans l'étiquette.
const DISTANCE_AFFICHAGE = 30;

for (const lieu of lieux) {
  lieu.objet = new THREE.Mesh(
    new THREE.ConeGeometry(1, 2.5, 16),          // un "pin" en forme de cône
    new THREE.MeshStandardMaterial({ color: lieu.couleur })
  );
  lieu.objet.rotation.x = Math.PI;               // pointe vers le bas
  lieu.objet.visible = false;                    // caché tant qu'on n'a pas le GPS
  scene.add(lieu.objet);

  lieu.etiquette = creerEtiquette(lieu.nom);
  lieu.etiquette.visible = false;
  scene.add(lieu.etiquette);
}

// ---------------------------------------------------------------------
// 4. Géolocalisation : on replace les objets à chaque nouvelle position
// ---------------------------------------------------------------------
let maPosition = null;

function surPosition(pos) {
  const lat = pos.coords.latitude;
  const lon = pos.coords.longitude;
  maPosition = { lat, lon, precision: pos.coords.accuracy };

  for (const lieu of lieux) {
    const d = distanceMetres(lat, lon, lieu.lat, lieu.lon);
    const direction = versLocal(lat, lon, lieu.lat, lieu.lon).normalize();
    const p = direction.multiplyScalar(Math.min(d, DISTANCE_AFFICHAGE));

    lieu.objet.position.set(p.x, 3, p.z);
    lieu.etiquette.position.set(p.x, 5, p.z);
    majEtiquette(lieu.etiquette, `${lieu.nom} · ${formaterDistance(d)}`);
    lieu.objet.visible = true;
    lieu.etiquette.visible = true;
  }

  if (!objetTestCree) {
    creerObjetTest(lat, lon);
    objetTestCree = true;
  }
  majObjetTest();
}

function formaterDistance(d) {
  return d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`;
}

// Petit objet 15 m au Nord-Est de la position de départ.
// Il est fixé à SA position GPS : si tu marches, tu t'en rapproches.
let objetTest = null;
function creerObjetTest(lat, lon) {
  objetTest = {
    lat: lat + 10 / 110540,                                        // +10 m au Nord
    lon: lon + 10 / (111320 * Math.cos(lat * Math.PI / 180)),      // +10 m à l'Est
    mesh: new THREE.Mesh(
      new THREE.TorusKnotGeometry(0.6, 0.2, 100, 16),
      new THREE.MeshStandardMaterial({ color: 'hotpink' })
    ),
    etiquette: creerEtiquette('Objet test')
  };
  scene.add(objetTest.mesh);
  scene.add(objetTest.etiquette);
}

function majObjetTest() {
  if (!objetTest || !maPosition) return;
  const p = versLocal(maPosition.lat, maPosition.lon, objetTest.lat, objetTest.lon);
  objetTest.mesh.position.set(p.x, 1.5, p.z);
  objetTest.etiquette.position.set(p.x, 2.8, p.z);
  const d = distanceMetres(maPosition.lat, maPosition.lon, objetTest.lat, objetTest.lon);
  majEtiquette(objetTest.etiquette, `Objet test · ${formaterDistance(d)}`);
}

// ---------------------------------------------------------------------
// 5. Orientation du téléphone (boussole) -> rotation de la caméra
// ---------------------------------------------------------------------
let capCible = 0;       // cap mesuré (0 = Nord, 90 = Est), en degrés
let capLisse = 0;       // cap lissé (évite que l'image tremble)
let inclinaison = 0;    // regarder vers le haut / le bas, en degrés
const LISSAGE = 0.1;

function surOrientation(event) {
  const angleEcran = (screen.orientation && screen.orientation.angle) || 0;

  if (event.webkitCompassHeading !== undefined) {
    // iPhone : donne directement le cap boussole
    capCible = event.webkitCompassHeading + angleEcran;
  } else if (event.alpha !== null) {
    // Android : alpha tourne dans le sens inverse d'une boussole
    capCible = 360 - (event.alpha - angleEcran);
  }

  // beta = 90° quand le téléphone est tenu bien droit (portrait)
  if (event.beta !== null && angleEcran === 0) {
    inclinaison = THREE.MathUtils.clamp(event.beta - 90, -80, 80);
  }
}

// ---------------------------------------------------------------------
// 6. Bouton Démarrer : caméra + boussole + GPS
// ---------------------------------------------------------------------
boutonStart.addEventListener('click', async () => {
  boutonStart.style.display = 'none';

  // a) Flux vidéo de la caméra arrière
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false
    });
  } catch (e) {
    info.textContent = 'Caméra inaccessible (il faut HTTPS ou localhost) : ' + e.message;
  }

  // b) Boussole (sur iPhone il faut demander la permission)
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function') {
    try { await DeviceOrientationEvent.requestPermission(); } catch (e) { /* refusé */ }
  }
  if ('ondeviceorientationabsolute' in window) {
    window.addEventListener('deviceorientationabsolute', surOrientation, true);   // Android
  } else {
    window.addEventListener('deviceorientation', surOrientation, true);           // iPhone
  }

  // c) GPS en continu
  navigator.geolocation.watchPosition(
    surPosition,
    (err) => { info.textContent = 'GPS : ' + err.message; },
    { enableHighAccuracy: true }
  );
});

// ---------------------------------------------------------------------
// 7. Boucle d'animation
// ---------------------------------------------------------------------
renderer.setAnimationLoop(() => {
  // Lissage du cap, en gérant le passage 359° -> 0°
  let delta = capCible - capLisse;
  if (Math.abs(delta) > 180) delta -= Math.sign(delta) * 360;
  capLisse = (capLisse + delta * LISSAGE + 360) % 360;

  // Cap vers la droite = rotation négative autour de Y dans Three.js
  camera.rotation.y = THREE.MathUtils.degToRad(-capLisse);
  camera.rotation.x = THREE.MathUtils.degToRad(inclinaison);

  // Petite animation : les objets tournent sur eux-mêmes
  for (const lieu of lieux) lieu.objet.rotation.y += 0.02;
  if (objetTest) objetTest.mesh.rotation.y += 0.02;

  // Texte d'info
  if (maPosition) {
    info.textContent =
      `Position : ${maPosition.lat.toFixed(5)}, ${maPosition.lon.toFixed(5)} (±${Math.round(maPosition.precision)} m)\n` +
      `Cap : ${capLisse.toFixed(0)}°`;
  }

  renderer.render(scene, camera);
});

// Si on tourne le téléphone ou redimensionne la fenêtre
window.addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
