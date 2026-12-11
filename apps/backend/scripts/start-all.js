// Lance les 7 services du backend dans UN SEUL processus Node (hebergement Render gratuit, 512 Mo).
// Chaque service ecoute en TCP sur 127.0.0.1 ; seule l'API Gateway est exposee (variable PORT).
// Chaque dist/apps/<service>/main.js demarre son application au chargement du module.
const path = require('node:path');

const MICROSERVICES = [
    'places-service',
    'regions-service',
    'weather-service',
    'auth-service',
    'users-service',
    'favorites-service',
];
const GATEWAY = 'api-gateway';
const DELAI_GATEWAY_MS = 4000;

function charger(nom) {
    const fichier = path.join(__dirname, '..', 'dist', 'apps', nom, 'main.js');

    try {
        require(fichier);
        console.log(`[start-all] ${nom} charge.`);
    } catch (erreur) {
        console.error(`[start-all] echec du chargement de ${nom} :`, erreur);
        process.exit(1);
    }
}

// Une erreur isolee dans un service ne doit pas arreter les six autres.
process.on('unhandledRejection', (raison) => {
    console.error('[start-all] promesse rejetee non geree :', raison);
});
process.on('uncaughtException', (erreur) => {
    console.error('[start-all] exception non geree :', erreur);
});

for (const nom of MICROSERVICES) {
    charger(nom);
}

setTimeout(() => charger(GATEWAY), DELAI_GATEWAY_MS);