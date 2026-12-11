/* =====================================================================
   geo.js - Outils de géolocalisation (aucune dépendance)
   ===================================================================== */

const RAYON_TERRE = 6371000;          // en mètres
const RAD = Math.PI / 180;            // pour convertir des degrés en radians

// Distance en mètres entre deux points GPS (formule de Haversine, vue au TD1)
export function distanceMetres(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 +
            Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * RAYON_TERRE * Math.asin(Math.sqrt(a));
}

// Position d'un point GPS par rapport à moi, en mètres vers l'Est et vers le Nord.
// Sur quelques centaines de mètres, on peut considérer la Terre comme plate :
//   1° de latitude  ≈ 110 540 m
//   1° de longitude ≈ 111 320 m × cos(latitude)
export function versLocal(maLat, maLon, lat, lon) {
  return {
    est:  (lon - maLon) * 111320 * Math.cos(maLat * RAD),
    nord: (lat - maLat) * 110540
  };
}

// Point GPS tiré au hasard entre dMin et dMax mètres autour de (lat, lon)
export function pointAleatoire(lat, lon, dMin, dMax) {
  const distance = dMin + Math.random() * (dMax - dMin);
  const angle = Math.random() * 2 * Math.PI;          // direction au hasard
  const nord = distance * Math.cos(angle);
  const est  = distance * Math.sin(angle);
  return {
    lat: lat + nord / 110540,
    lon: lon + est / (111320 * Math.cos(lat * RAD))
  };
}

// Direction (cap) vers un point : 0° = Nord, 90° = Est, 180° = Sud, 270° = Ouest
export function capVers(maLat, maLon, lat, lon) {
  const { est, nord } = versLocal(maLat, maLon, lat, lon);
  return (Math.atan2(est, nord) / RAD + 360) % 360;
}

// 23 -> "23 m", 1520 -> "1.5 km"
export function formaterDistance(d) {
  return d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`;
}
