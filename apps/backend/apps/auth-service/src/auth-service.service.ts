import {
    Inject,
    Injectable,
} from '@nestjs/common';

import {
    ClientProxy,
    RpcException,
} from '@nestjs/microservices';

import { JwtService } from '@nestjs/jwt';

import * as bcrypt from 'bcrypt';

import {
    createHash,
} from 'crypto';

import {
    firstValueFrom,
} from 'rxjs';

import type {
    StringValue,
} from 'ms';

import {
    PrismaService,
} from '../../common/prisma/prisma.service';


// ======================================================
// PAYLOADS
// ======================================================

export interface InscriptionPayload {
    email: string;
    prenom: string;
    nom: string;
    password: string;
    displayName?: string;
}

export interface ConnexionPayload {
    email: string;
    password: string;
}

export interface RafraichissementPayload {
    refreshToken: string;
}

export interface DeconnexionPayload {
    refreshToken: string;
}


// ======================================================
// UTILISATEUR INTERNE POUR AUTHENTIFICATION
// ======================================================

interface UtilisateurAuthentification {
    id: number;
    email: string;
    prenom: string;
    nom: string;

    displayName?: string | null;
    avatarUrl?: string | null;

    role: string;
    estActif: boolean;

    emailVerifiedAt?:
    Date |
    string |
    null;

    lastLoginAt?:
    Date |
    string |
    null;

    passwordHash: string;

    createdAt?:
    Date |
    string;

    updatedAt?:
    Date |
    string;
}


// ======================================================
// PAYLOAD JWT
// ======================================================

interface JwtRefreshPayload {
    sub: number;
    email: string;
    role: string;
    type: string;
}


// ======================================================
// SERVICE
// ======================================================

@Injectable()
export class AuthServiceService {

    private readonly nombreRounds =
        12;

    constructor(
        @Inject('USERS_SERVICE')
        private readonly usersClient:
            ClientProxy,

        private readonly jwtService:
            JwtService,

        private readonly prisma:
            PrismaService,
    ) { }


    // ==================================================
    // HEALTH
    // ==================================================

    getHealth() {
        return {
            service:
                'auth-service',

            status:
                'ok',

            timestamp:
                new Date().toISOString(),
        };
    }


    // ==================================================
    // INSCRIPTION
    // ==================================================

    async inscrire(
        payload: InscriptionPayload,
    ) {
        const email =
            payload.email
                ?.trim()
                .toLowerCase();

        const prenom =
            payload.prenom
                ?.trim();

        const nom =
            payload.nom
                ?.trim();

        const password =
            payload.password;

        const displayName =
            payload.displayName
                ?.trim() ||
            undefined;


        // ----------------------------------------------
        // Validation email
        // ----------------------------------------------

        if (!email) {
            throw new RpcException(
                'L’adresse courriel est obligatoire.',
            );
        }

        const formatEmail =
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!formatEmail.test(email)) {
            throw new RpcException(
                'L’adresse courriel est invalide.',
            );
        }


        // ----------------------------------------------
        // Validation prénom
        // ----------------------------------------------

        if (!prenom) {
            throw new RpcException(
                'Le prénom est obligatoire.',
            );
        }


        // ----------------------------------------------
        // Validation nom
        // ----------------------------------------------

        if (!nom) {
            throw new RpcException(
                'Le nom est obligatoire.',
            );
        }


        // ----------------------------------------------
        // Validation mot de passe
        // ----------------------------------------------

        if (
            typeof password !==
            'string' ||
            password.length < 8
        ) {
            throw new RpcException(
                'Le mot de passe doit contenir au moins 8 caractères.',
            );
        }


        // ----------------------------------------------
        // Hash bcrypt
        // ----------------------------------------------

        const passwordHash =
            await bcrypt.hash(
                password,
                this.nombreRounds,
            );


        // ----------------------------------------------
        // Création utilisateur
        // ----------------------------------------------

        const reponse =
            await firstValueFrom(
                this.usersClient.send(
                    {
                        cmd:
                            'users.create',
                    },
                    {
                        email,
                        prenom,
                        nom,
                        passwordHash,
                        displayName,
                    },
                ),
            );


        return {
            ...reponse,

            message:
                'Compte créé avec succès.',
        };
    }


    // ==================================================
    // CONNEXION
    // ==================================================

    async connecter(
        payload: ConnexionPayload,
    ) {
        const email =
            payload.email
                ?.trim()
                .toLowerCase();

        const password =
            payload.password;


        // ----------------------------------------------
        // Validation email
        // ----------------------------------------------

        if (!email) {
            throw new RpcException(
                'L’adresse courriel est obligatoire.',
            );
        }

        const formatEmail =
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!formatEmail.test(email)) {
            throw new RpcException(
                'L’adresse courriel est invalide.',
            );
        }


        // ----------------------------------------------
        // Validation mot de passe
        // ----------------------------------------------

        if (
            typeof password !==
            'string' ||
            !password
        ) {
            throw new RpcException(
                'Le mot de passe est obligatoire.',
            );
        }


        // ----------------------------------------------
        // Recherche utilisateur
        // ----------------------------------------------

        const utilisateur =
            await firstValueFrom(
                this.usersClient.send<
                    UtilisateurAuthentification |
                    null
                >(
                    {
                        cmd:
                            'users.findForAuth',
                    },
                    {
                        email,
                    },
                ),
            );


        if (!utilisateur) {
            throw new RpcException(
                'Adresse courriel ou mot de passe incorrect.',
            );
        }


        // ----------------------------------------------
        // Vérification compte actif
        // ----------------------------------------------

        if (!utilisateur.estActif) {
            throw new RpcException(
                'Ce compte utilisateur est désactivé.',
            );
        }


        // ----------------------------------------------
        // Vérification hash
        // ----------------------------------------------

        if (!utilisateur.passwordHash) {
            throw new RpcException(
                'Impossible de vérifier les informations de connexion.',
            );
        }


        // ----------------------------------------------
        // Comparaison bcrypt
        // ----------------------------------------------

        const motDePasseValide =
            await bcrypt.compare(
                password,
                utilisateur.passwordHash,
            );

        if (!motDePasseValide) {
            throw new RpcException(
                'Adresse courriel ou mot de passe incorrect.',
            );
        }


        // ----------------------------------------------
        // Mise à jour de la dernière connexion
        // ----------------------------------------------

        await firstValueFrom(
            this.usersClient.send(
                {
                    cmd:
                        'users.updateLastLogin',
                },
                {
                    id:
                        utilisateur.id,
                },
            ),
        );


        // ----------------------------------------------
        // Génération Access Token
        // ----------------------------------------------

        const accessTokenExpiresIn =
            (
                process.env
                    .JWT_ACCESS_EXPIRES_IN ??
                '15m'
            ) as StringValue;

        const accessToken =
            await this.jwtService.signAsync(
                {
                    sub:
                        utilisateur.id,

                    email:
                        utilisateur.email,

                    role:
                        utilisateur.role,

                    type:
                        'access',
                },
                {
                    secret:
                        process.env
                            .JWT_ACCESS_SECRET ??
                        'dev-access-secret-a-remplacer',

                    expiresIn:
                        accessTokenExpiresIn,
                },
            );


        // ----------------------------------------------
        // Configuration Refresh Token
        // ----------------------------------------------

        const refreshSecret =
            process.env
                .JWT_REFRESH_SECRET;

        if (!refreshSecret) {
            throw new RpcException(
                'La configuration JWT_REFRESH_SECRET est manquante.',
            );
        }

        const refreshTokenExpiresIn =
            (
                process.env
                    .JWT_REFRESH_EXPIRES_IN ??
                '7d'
            ) as StringValue;


        // ----------------------------------------------
        // Génération Refresh Token
        // ----------------------------------------------

        const refreshToken =
            await this.jwtService.signAsync(
                {
                    sub:
                        utilisateur.id,

                    email:
                        utilisateur.email,

                    role:
                        utilisateur.role,

                    type:
                        'refresh',
                },
                {
                    secret:
                        refreshSecret,

                    expiresIn:
                        refreshTokenExpiresIn,
                },
            );


        // ----------------------------------------------
        // Récupération expiration du Refresh Token
        // ----------------------------------------------

        const refreshPayload =
            this.jwtService.decode(
                refreshToken,
            ) as {
                exp?: number;
            } | null;

        if (!refreshPayload?.exp) {
            throw new RpcException(
                'Impossible de déterminer l’expiration du jeton de rafraîchissement.',
            );
        }

        const expiresAt =
            new Date(
                refreshPayload.exp *
                1000,
            );


        // ----------------------------------------------
        // Hash SHA-256 du Refresh Token
        // ----------------------------------------------

        const refreshTokenHash =
            this.hacherRefreshToken(
                refreshToken,
            );


        // ----------------------------------------------
        // Sauvegarde dans PostgreSQL
        // ----------------------------------------------

        await this.prisma
            .refreshToken
            .create({
                data: {
                    token:
                        refreshTokenHash,

                    userId:
                        utilisateur.id,

                    expiresAt,
                },
            });


        // ----------------------------------------------
        // Retirer passwordHash de la réponse
        // ----------------------------------------------

        const {
            passwordHash,
            ...utilisateurSansMotDePasse
        } = utilisateur;


        return {
            utilisateur:
                utilisateurSansMotDePasse,

            accessToken,

            refreshToken,

            accessTokenExpiresIn:
                process.env
                    .JWT_ACCESS_EXPIRES_IN ??
                '15m',

            refreshTokenExpiresIn:
                process.env
                    .JWT_REFRESH_EXPIRES_IN ??
                '7d',

            message:
                'Connexion réussie.',
        };
    }


    // ==================================================
    // RAFRAÎCHISSEMENT DE L'ACCESS TOKEN
    // ==================================================

    async rafraichir(
        payload: RafraichissementPayload,
    ) {
        const refreshToken =
            payload.refreshToken
                ?.trim();


        // ----------------------------------------------
        // Vérification présence du token
        // ----------------------------------------------

        if (!refreshToken) {
            throw new RpcException(
                'Le jeton de rafraîchissement est obligatoire.',
            );
        }


        // ----------------------------------------------
        // Secret Refresh Token
        // ----------------------------------------------

        const refreshSecret =
            process.env
                .JWT_REFRESH_SECRET;

        if (!refreshSecret) {
            throw new RpcException(
                'La configuration JWT_REFRESH_SECRET est manquante.',
            );
        }


        // ----------------------------------------------
        // Vérifier signature + expiration JWT
        // ----------------------------------------------

        let jwtPayload:
            JwtRefreshPayload;

        try {
            jwtPayload =
                await this.jwtService
                    .verifyAsync<JwtRefreshPayload>(
                        refreshToken,
                        {
                            secret:
                                refreshSecret,
                        },
                    );
        }
        catch {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide ou expiré.',
            );
        }


        // ----------------------------------------------
        // Vérifier type refresh
        // ----------------------------------------------

        if (
            jwtPayload.type !==
            'refresh'
        ) {
            throw new RpcException(
                'Le type de jeton est invalide.',
            );
        }


        // ----------------------------------------------
        // Vérifier userId
        // ----------------------------------------------

        const userId =
            Number(
                jwtPayload.sub,
            );

        if (
            !Number.isInteger(userId) ||
            userId <= 0
        ) {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide.',
            );
        }


        // ----------------------------------------------
        // Hash du token reçu
        // ----------------------------------------------

        const refreshTokenHash =
            this.hacherRefreshToken(
                refreshToken,
            );


        // ----------------------------------------------
        // Recherche dans PostgreSQL
        // ----------------------------------------------

        const tokenEnregistre =
            await this.prisma
                .refreshToken
                .findUnique({
                    where: {
                        token:
                            refreshTokenHash,
                    },
                });


        if (!tokenEnregistre) {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide.',
            );
        }


        // ----------------------------------------------
        // Vérifier propriétaire du token
        // ----------------------------------------------

        if (
            tokenEnregistre.userId !==
            userId
        ) {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide.',
            );
        }


        // ----------------------------------------------
        // Vérifier révocation
        // ----------------------------------------------

        if (
            tokenEnregistre.revokedAt
        ) {
            throw new RpcException(
                'Le jeton de rafraîchissement a été révoqué.',
            );
        }


        // ----------------------------------------------
        // Vérifier expiration en base
        // ----------------------------------------------

        if (
            tokenEnregistre.expiresAt <=
            new Date()
        ) {
            throw new RpcException(
                'Le jeton de rafraîchissement est expiré.',
            );
        }


        // ----------------------------------------------
        // Récupérer l'utilisateur
        // ----------------------------------------------

        const utilisateur =
            await firstValueFrom(
                this.usersClient.send<
                    UtilisateurAuthentification |
                    null
                >(
                    {
                        cmd:
                            'users.findForAuth',
                    },
                    {
                        email:
                            jwtPayload.email,
                    },
                ),
            );


        if (!utilisateur) {
            throw new RpcException(
                'Utilisateur introuvable.',
            );
        }


        // ----------------------------------------------
        // Vérification correspondance utilisateur
        // ----------------------------------------------

        if (
            utilisateur.id !==
            userId
        ) {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide.',
            );
        }


        // ----------------------------------------------
        // Vérification utilisateur actif
        // ----------------------------------------------

        if (!utilisateur.estActif) {
            throw new RpcException(
                'Ce compte utilisateur est désactivé.',
            );
        }


        // ----------------------------------------------
        // Générer nouvel Access Token
        // ----------------------------------------------

        const accessTokenExpiresIn =
            (
                process.env
                    .JWT_ACCESS_EXPIRES_IN ??
                '15m'
            ) as StringValue;

        const accessToken =
            await this.jwtService.signAsync(
                {
                    sub:
                        utilisateur.id,

                    email:
                        utilisateur.email,

                    role:
                        utilisateur.role,

                    type:
                        'access',
                },
                {
                    secret:
                        process.env
                            .JWT_ACCESS_SECRET ??
                        'dev-access-secret-a-remplacer',

                    expiresIn:
                        accessTokenExpiresIn,
                },
            );


        return {
            accessToken,

            accessTokenExpiresIn:
                process.env
                    .JWT_ACCESS_EXPIRES_IN ??
                '15m',

            message:
                'Jeton d’accès renouvelé avec succès.',
        };
    }


    // ==================================================
    // DÉCONNEXION
    // ==================================================

    async deconnecter(
        payload: DeconnexionPayload,
    ) {
        const refreshToken =
            payload.refreshToken
                ?.trim();


        // ----------------------------------------------
        // Vérification présence du token
        // ----------------------------------------------

        if (!refreshToken) {
            throw new RpcException(
                'Le jeton de rafraîchissement est obligatoire.',
            );
        }


        // ----------------------------------------------
        // Hash du Refresh Token
        // ----------------------------------------------

        const refreshTokenHash =
            this.hacherRefreshToken(
                refreshToken,
            );


        // ----------------------------------------------
        // Recherche du token en base
        // ----------------------------------------------

        const tokenEnregistre =
            await this.prisma
                .refreshToken
                .findUnique({
                    where: {
                        token:
                            refreshTokenHash,
                    },
                });


        if (!tokenEnregistre) {
            throw new RpcException(
                'Le jeton de rafraîchissement est invalide.',
            );
        }


        // ----------------------------------------------
        // Vérifier s'il est déjà révoqué
        // ----------------------------------------------

        if (tokenEnregistre.revokedAt) {
            return {
                message:
                    'Session déjà déconnectée.',
            };
        }


        // ----------------------------------------------
        // Révoquer le Refresh Token
        // ----------------------------------------------

        await this.prisma
            .refreshToken
            .update({
                where: {
                    token:
                        refreshTokenHash,
                },

                data: {
                    revokedAt:
                        new Date(),
                },
            });


        return {
            message:
                'Déconnexion réussie.',
        };
    }


    // ==================================================
    // HASH DU REFRESH TOKEN
    // ==================================================

    private hacherRefreshToken(
        token: string,
    ): string {
        return createHash(
            'sha256',
        )
            .update(token)
            .digest('hex');
    }
}