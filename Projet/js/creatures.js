/* =====================================================================
   creatures.js - Les espèces de GéoMon et leur modèle 3D
   ===================================================================== */
import * as THREE from 'three';

// Toutes les espèces du jeu.
//   poids  : plus il est grand, plus l'espèce apparaît souvent
//   chance : probabilité de réussir la capture (0.8 = 80 %)
export const ESPECES = [
  { id: 'flammeche', nom: 'Flammèche', type: 'Feu',        emoji: '🔥', couleur: '#ff6b35', rarete: 'Commun',     poids: 20, chance: 0.8 },
  { id: 'goutteline', nom: 'Goutteline', type: 'Eau',      emoji: '💧', couleur: '#3a86ff', rarete: 'Commun',     poids: 20, chance: 0.8 },
  { id: 'feuillu',   nom: 'Feuillu',   type: 'Plante',     emoji: '🌿', couleur: '#52b788', rarete: 'Commun',     poids: 20, chance: 0.8 },
  { id: 'rocaillou', nom: 'Rocaillou', type: 'Roche',      emoji: '🪨', couleur: '#8d8d8d', rarete: 'Commun',     poids: 15, chance: 0.75 },
  { id: 'voltigeon', nom: 'Voltigeon', type: 'Électrique', emoji: '⚡', couleur: '#ffd60a', rarete: 'Rare',       poids: 8,  chance: 0.5 },
  { id: 'givrelle',  nom: 'Givrelle',  type: 'Glace',      emoji: '❄️', couleur: '#90e0ef', rarete: 'Rare',       poids: 8,  chance: 0.5 },
  { id: 'nebulo',    nom: 'Nébulo',    type: 'Spectre',    emoji: '👻', couleur: '#9d4edd', rarete: 'Rare',       poids: 6,  chance: 0.45 },
  { id: 'solaris',   nom: 'Solaris',   type: 'Légendaire', emoji: '☀️', couleur: '#ffb703', rarete: 'Légendaire', poids: 2,  chance: 0.25 },
];

export function especeParId(id) {
  return ESPECES.find(e => e.id === id);
}

// Tirage au sort pondéré : une espèce de poids 20 sort 10 fois plus
// souvent qu'une espèce de poids 2.
// typesBonus : types favorisés par l'environnement (ex. ['Eau'] près de la mer),
// leur poids est multiplié par 4.
export function tirerEspece(typesBonus = []) {
  const poidsDe = (e) => e.poids * (typesBonus.includes(e.type) ? 4 : 1);
  const total = ESPECES.reduce((somme, e) => somme + poidsDe(e), 0);
  let tirage = Math.random() * total;
  for (const e of ESPECES) {
    tirage -= poidsDe(e);
    if (tirage <= 0) return e;
  }
  return ESPECES[0];
}

// Niveau d'une créature sauvage : les rares sont un peu plus fortes
export function tirerNiveau(espece) {
  const bonus = { 'Commun': 0, 'Rare': 4, 'Légendaire': 10 }[espece.rarete] || 0;
  return 1 + bonus + Math.floor(Math.random() * 10);
}

// Statistiques selon le niveau (serviront pour les combats)
export function statsDe(niveau) {
  return {
    pvMax: 20 + niveau * 5,
    attaque: 5 + niveau * 2
  };
}

// Expérience nécessaire pour passer au niveau suivant
export function xpPourNiveau(niveau) {
  return 20 + niveau * 10;
}

// Construit le modèle 3D d'une créature avec des formes simples.
// Le modèle mesure environ 1,3 m de haut (un peu plus si son niveau est élevé)
// et regarde vers +Z.
export function creerModele(espece, niveau = 1) {
  const groupe = new THREE.Group();
  const couleur = new THREE.Color(espece.couleur);
  const clair = couleur.clone().lerp(new THREE.Color('white'), 0.6);

  const matCorps = new THREE.MeshStandardMaterial({ color: couleur, roughness: 0.5 });
  const matClair = new THREE.MeshStandardMaterial({ color: clair, roughness: 0.5 });
  const matBlanc = new THREE.MeshStandardMaterial({ color: 'white' });
  const matNoir  = new THREE.MeshStandardMaterial({ color: '#111111' });

  // Les spectres sont un peu transparents
  if (espece.type === 'Spectre') {
    matCorps.transparent = true;
    matCorps.opacity = 0.75;
  }

  // Corps
  const corps = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 32), matCorps);
  corps.scale.set(1, 1.1, 1);
  corps.position.y = 0.6;
  groupe.add(corps);

  // Ventre (couleur plus claire, devant)
  const ventre = new THREE.Mesh(new THREE.SphereGeometry(0.32, 32, 32), matClair);
  ventre.position.set(0, 0.5, 0.25);
  ventre.scale.z = 0.6;
  groupe.add(ventre);

  // Éléments symétriques : côté gauche (-1) et droit (+1)
  for (const cote of [-1, 1]) {
    // Œil = boule blanche + pupille noire
    const oeil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 16), matBlanc);
    oeil.position.set(cote * 0.18, 0.78, 0.4);
    groupe.add(oeil);
    const pupille = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 16), matNoir);
    pupille.position.set(cote * 0.18, 0.78, 0.5);
    groupe.add(pupille);

    // Oreille = cône penché vers l'extérieur
    const oreille = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 16), matCorps);
    oreille.position.set(cote * 0.28, 1.2, 0);
    oreille.rotation.z = -cote * 0.35;
    groupe.add(oreille);

    // Pied = boule aplatie
    const pied = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 16), matClair);
    pied.position.set(cote * 0.22, 0.08, 0.1);
    pied.scale.y = 0.6;
    groupe.add(pied);
  }

  // Les légendaires ont une auréole dorée
  if (espece.rarete === 'Légendaire') {
    const aureole = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.04, 16, 48),
      new THREE.MeshStandardMaterial({ color: '#ffd700', emissive: '#aa7700' })
    );
    aureole.rotation.x = Math.PI / 2;
    aureole.position.y = 1.5;
    groupe.add(aureole);
  }

  const taille = 0.9 + Math.min(niveau, 30) * 0.02;
  groupe.scale.setScalar(taille);
  groupe.userData.espece = espece;
  groupe.userData.taille = taille;
  return groupe;
}

// La "GéoBall" lancée pour capturer : moitié rouge, moitié blanche
export function creerBall() {
  const groupe = new THREE.Group();
  const r = 0.12;
  const haut = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: '#e63946' })
  );
  const bas = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 'white' })
  );
  const bande = new THREE.Mesh(
    new THREE.TorusGeometry(r, 0.012, 8, 32),
    new THREE.MeshStandardMaterial({ color: '#111111' })
  );
  bande.rotation.x = Math.PI / 2;
  groupe.add(haut, bas, bande);
  return groupe;
}
