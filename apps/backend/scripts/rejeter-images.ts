/**
 * REJETER DES IMAGES MAL ASSOCIÉES — masque des photos qui ne correspondent pas au lieu.
 *
 * Ne SUPPRIME rien : passe seulement le statut des images du lieu à REJETEE. Une image
 * REJETEE n'est plus publique (le site affiche alors le visuel de remplacement du lieu).
 * Réversible : le journal contient le statut d'origine de chaque image, et une copie des
 * lignes est faite dans le schéma sauvegardes avant la modification.
 *
 * Utilisation (depuis apps/backend) :
 *
 *   À BLANC (par défaut, lecture seule) — liste les images concernées :
 *     npx tsx scripts/rejeter-images.ts --lieux=94,146,62
 *
 *   Écriture (confirmation « ENRICHIR » demandée) :
 *     npx tsx scripts/rejeter-images.ts --lieux=94,146,62 --executer
 *
 * --lieux = identifiants des LIEUX (colonne id de places), séparés par des virgules.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ClientSql {
    query: (sql: string, parametres?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}

export interface Dependances {
    client: ClientSql;
    dossierRapports: string;
    ecrire: (ligne: string) => void;
    ecrireFichier: (chemin: string, contenu: string) => void;
    demander: (question: string) => Promise<string>;
    maintenant: () => Date;
}

const MOT_CONFIRMATION = 'ENRICHIR';

export function lireOptions(argv: string[]): { lieux: number[]; executer: boolean } {
    let lieux: number[] = [];
    let executer = false;

    for (const argument of argv) {
        if (argument === '--executer') {
            executer = true;
        } else if (argument.startsWith('--lieux=')) {
            lieux = argument
                .slice('--lieux='.length)
                .split(',')
                .map((v) => Number(v.trim()))
                ;
        } else {
            throw new Error(`Option inconnue : ${argument}`);
        }
    }

    if (lieux.length === 0 || lieux.some((id) => !Number.isInteger(id) || id < 1)) {
        throw new Error('--lieux=id1,id2,… est obligatoire (identifiants entiers positifs).');
    }

    if (lieux.length > 100) {
        throw new Error('Maximum 100 lieux par exécution.');
    }

    return { lieux: [...new Set(lieux)], executer };
}

function horodatage(date: Date): string {
    const d = (n: number) => String(n).padStart(2, '0');

    return (
        `${date.getFullYear()}${d(date.getMonth() + 1)}${d(date.getDate())}` +
        `${d(date.getHours())}${d(date.getMinutes())}${d(date.getSeconds())}`
    );
}

export async function executer(argv: string[], deps: Dependances): Promise<void> {
    const options = lireOptions(argv);

    const lignes = (
        await deps.client.query(
            `SELECT i.id AS image_id, p.id AS lieu_id, p.nom, p.ville, i.titre, i.statut::text AS statut
             FROM place_images i
             JOIN places p ON p.id = i."placeId"
             WHERE p.id = ANY($1::int[])
             ORDER BY p.id, i.id`,
            [options.lieux],
        )
    ).rows;

    deps.ecrire(
        options.executer
            ? 'MODE ÉCRITURE demandé : une confirmation sera exigée.\n'
            : 'MODE À BLANC : aucune écriture dans la base de données.\n',
    );

    const trouves = new Set(lignes.map((l) => Number(l.lieu_id)));

    for (const id of options.lieux) {
        if (!trouves.has(id)) {
            deps.ecrire(`  ✗ lieu ${id} : aucune image trouvée (identifiant inexistant ou lieu sans image)`);
        }
    }

    for (const l of lignes) {
        const deja = String(l.statut) === 'REJETEE';

        deps.ecrire(
            `  ${deja ? '–' : '✓'} lieu ${l.lieu_id} « ${l.nom} » (${l.ville ?? ''}) : image ${l.image_id} ` +
            `« ${l.titre ?? ''} » [${l.statut}]${deja ? ' déjà rejetée' : ' → REJETEE'}`,
        );
    }

    const aModifier = lignes.filter((l) => String(l.statut) !== 'REJETEE');

    deps.ecrire(`\nÀ rejeter : ${aModifier.length} image(s) sur ${trouves.size} lieu(x). Aucune suppression.`);

    if (!options.executer) {
        deps.ecrire('À blanc terminé. Ajoutez --executer pour écrire (une confirmation sera demandée).');

        return;
    }

    if (aModifier.length === 0) {
        deps.ecrire('Rien à faire.');

        return;
    }

    const colonnes = (
        await deps.client.query(
            `SELECT column_name, column_default, udt_name
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'place_images'`,
        )
    ).rows;
    const parNom = new Map(colonnes.map((c) => [String(c.column_name), c]));
    const typeStatut = String(parNom.get('statut')?.udt_name ?? '');

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(typeStatut)) {
        deps.ecrire('Colonne place_images.statut inattendue : aucune écriture.');

        return;
    }

    const valeurs = (
        await deps.client.query(`SELECT unnest(enum_range(NULL::"${typeStatut}"))::text AS v`)
    ).rows.map((r) => String(r.v));

    if (!valeurs.includes('REJETEE')) {
        deps.ecrire('Statut REJETEE inconnu dans la base : aucune écriture.');

        return;
    }

    const reponse = await deps.demander(
        `\nRejeter ${aModifier.length} image(s) ? Tapez ${MOT_CONFIRMATION} pour confirmer : `,
    );

    if (reponse.trim() !== MOT_CONFIRMATION) {
        deps.ecrire('Confirmation incorrecte : aucune écriture effectuée.');

        return;
    }

    const horo = horodatage(deps.maintenant());
    const table = `place_images_rejet_${horo}`;
    const ids = aModifier.map((l) => Number(l.image_id));
    const avecMiseAJour = parNom.has('updatedAt');

    await deps.client.query('BEGIN');

    try {
        await deps.client.query('CREATE SCHEMA IF NOT EXISTS sauvegardes');
        await deps.client.query(
            `CREATE TABLE sauvegardes."${table}" AS SELECT * FROM place_images WHERE id = ANY($1::int[])`,
            [ids],
        );
        await deps.client.query(
            `UPDATE place_images
             SET statut = 'REJETEE'::"${typeStatut}"${avecMiseAJour ? ', "updatedAt" = now()' : ''}
             WHERE id = ANY($1::int[]) AND statut::text <> 'REJETEE'`,
            [ids],
        );
        await deps.client.query('COMMIT');
    } catch (error: unknown) {
        await deps.client.query('ROLLBACK').catch(() => undefined);
        throw error;
    }

    const journal = join(deps.dossierRapports, `journal-rejet-images-${horo}.json`);

    deps.ecrireFichier(
        journal,
        JSON.stringify(
            {
                sauvegarde: `sauvegardes.${table}`,
                images: aModifier.map((l) => ({
                    imageId: Number(l.image_id),
                    lieuId: Number(l.lieu_id),
                    statutAvant: String(l.statut),
                })),
            },
            null,
            2,
        ),
    );
    deps.ecrire(`\nSauvegarde créée : sauvegardes.${table}`);
    deps.ecrire(`${ids.length} image(s) rejetée(s). Journal : ${journal}`);
}

async function principal(): Promise<void> {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('dotenv').config({ quiet: true });

    if (!process.env.DATABASE_URL) {
        throw new Error('DATABASE_URL est absente du fichier .env.');
    }

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Client } = require('pg') as typeof import('pg');
    const client = new Client({
        connectionString: process.env.DATABASE_URL,
        ssl: process.env.DATABASE_SSL === 'false' ? undefined : { rejectUnauthorized: false },
    });

    await client.connect();

    try {
        await executer(process.argv.slice(2), {
            client: client as unknown as ClientSql,
            dossierRapports: join(process.cwd(), 'rapports-enrichissement'),
            ecrire: (ligne) => console.log(ligne),
            ecrireFichier: (chemin, contenu) => {
                mkdirSync(join(chemin, '..'), { recursive: true });
                writeFileSync(chemin, contenu, 'utf-8');
            },
            demander: async (question) => {
                // eslint-disable-next-line @typescript-eslint/no-require-imports
                const readline = require('node:readline/promises') as typeof import('node:readline/promises');
                const interface_ = readline.createInterface({ input: process.stdin, output: process.stdout });
                const reponse = await interface_.question(question);

                interface_.close();

                return reponse;
            },
            maintenant: () => new Date(),
        });
    } finally {
        await client.end();
    }
}

if (require.main === module) {
    principal().catch((error: unknown) => {
        console.error(`\nErreur : ${error instanceof Error ? error.message : String(error)}`);
        process.exitCode = 1;
    });
}
