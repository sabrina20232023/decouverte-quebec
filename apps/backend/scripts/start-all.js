// Lance les 7 services du backend dans un seul conteneur (hebergement Render).
// Les services ecoutent en TCP sur 127.0.0.1 ; seule l'API Gateway est exposee (PORT).
const { spawn } = require('node:child_process');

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

const enfants = [];
let arret = false;

function lancer(nom) {
    const enfant = spawn(
        process.execPath,
        ['--max-old-space-size=96', `dist/apps/${nom}/main.js`],
        { stdio: 'inherit', env: process.env },
    );

    enfant.on('exit', (code, signal) => {
        if (arret) {
            return;
        }

        console.error(`[start-all] ${nom} s'est arrete (code ${code}, signal ${signal}).`);
        arreterTout(1);
    });

    enfants.push(enfant);
}

function arreterTout(code) {
    arret = true;

    for (const enfant of enfants) {
        enfant.kill('SIGTERM');
    }

    setTimeout(() => process.exit(code), 1500);
}

process.on('SIGTERM', () => arreterTout(0));
process.on('SIGINT', () => arreterTout(0));

for (const nom of MICROSERVICES) {
    lancer(nom);
}

setTimeout(() => lancer(GATEWAY), DELAI_GATEWAY_MS);