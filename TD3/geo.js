import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// 1. Scène + caméra + rendu + lumière
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
camera.position.z = 3;
const renderer = new THREE.WebGLRenderer();
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);
new OrbitControls(camera, renderer.domElement);   // tourner à la souris
scene.add(new THREE.AmbientLight(0xffffff, 3));

// 2. La Terre (sphère rayon 1 + texture)
const loader = new THREE.TextureLoader();
const terre = new THREE.Mesh(
  new THREE.SphereGeometry(1, 64, 64),
  new THREE.MeshStandardMaterial({
    map: loader.load('https://threejs.org/examples/textures/planets/earth_atmos_2048.jpg')
  })
);
scene.add(terre);

// 3. Conversion lat/lon en x,y,z (dans Three.js, Y = vers le haut)
function latLon(lat, lon) {
  lat = lat * Math.PI / 180;
  lon = lon * Math.PI / 180;
  return new THREE.Vector3(
     Math.cos(lat) * Math.cos(lon),
     Math.sin(lat),
    -Math.cos(lat) * Math.sin(lon)
  );
}

// 4. Ma position en boule rouge
navigator.geolocation.getCurrentPosition(pos => {
  const point = new THREE.Mesh(
    new THREE.SphereGeometry(0.02),
    new THREE.MeshBasicMaterial({ color: 'red' })
  );
  point.position.copy(latLon(pos.coords.latitude, pos.coords.longitude));
  scene.add(point);
});

// 5. Pays (restcountries) -> drapeau
const cle = 'rc_live_206ccf1f9d854a26bb8a3dd5cbb98272';  // clé d'API gratuite sur https://restcountries.com/
['france', 'japan', 'brazil', 'canada', 'australia', 'cameroun','benin','belgique','argentine','chine','portugal',].forEach(nom => {
  fetch(`https://api.restcountries.com/countries/v5?q=${nom}&limit=1&api_key=${cle}`)
    .then(r => r.json())
    .then(json => {
      const pays = json.data.objects[0];
      // Les images de flags.restcountries.com sont bloquées par CORS dans WebGL :
      // on récupère le code du pays ("fr.png") et on prend l'image sur flagcdn.com
      const code = pays.flag.url_png.split('/').pop();
      const drapeau = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: loader.load('https://flagcdn.com/w160/' + code) })
      );
      drapeau.scale.set(0.12, 0.08, 1);
      drapeau.position.copy(latLon(pays.coordinates.lat, pays.coordinates.lng).multiplyScalar(1.05));
      scene.add(drapeau);
    });
});

// 6. Animation
renderer.setAnimationLoop(() => renderer.render(scene, camera));