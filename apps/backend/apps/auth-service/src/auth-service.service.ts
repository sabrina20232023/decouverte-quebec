import { Inject, Injectable } from '@nestjs/common';

import { ClientProxy, RpcException } from '@nestjs/microservices';

import { JwtService } from '@nestjs/jwt';

import * as bcrypt from 'bcrypt';

import { createHash } from 'crypto';

import { firstValueFrom } from 'rxjs';

import type { StringValue } from 'ms';

import { PrismaService } from '../../common/prisma/prisma.service';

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

  emailVerifiedAt?: Date | string | null;

  lastLoginAt?: Date | string | null;

  passwordHash: string;

  createdAt?: Date | string;

  updatedAt?: Date | string;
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
  private readonly nombreRounds = 12;

  constructor(
    @Inject('USERS_SERVICE')
    private readonly usersClient: ClientProxy,

    private readonly jwtService: JwtService,

    private readonly prisma: PrismaService,
  ) {}

  // ==================================================
  // HEALTH
  // ==================================================

  getHealth() {
    return {
      service: 'auth-service',

      status: 'ok',

      timestamp: new Date().toISOString(),
    };
  }

  // ==================================================
  // INSCRIPTION
  // ==================================================

  async inscrire(payload: InscriptionPayload) {
    const email = payload.email?.trim().toLowerCase();

    const prenom = payload.prenom?.trim();

    const nom = payload.nom?.trim();

    const password = payload.password;

    const displayName = payload.displayName?.trim() || undefined;

    // ----------------------------------------------
    // Validation email
    // ----------------------------------------------

    if (!email) {
      throw new RpcException('L�adresse courriel est obligatoire.');
    }

    const formatEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!formatEmail.test(email)) {
      throw new RpcException('L�adresse courriel est invalide.');
    }

    // ----------------------------------------------
    // Validation pr�nom
    // ----------------------------------------------

    if (!prenom) {
      throw new RpcException('Le pr�nom est obligatoire.');
    }

    // ----------------------------------------------
    // Validation nom
    // ----------------------------------------------

    if (!nom) {
      throw new RpcException('Le nom est obligatoire.');
    }

    // ----------------------------------------------
    // Validation mot de passe
    // ----------------------------------------------

    if (typeof password !== 'string' || password.length < 8) {
      throw new RpcException(
        'Le mot de passe doit contenir au moins 8 caract�res.',
      );
    }

    // ----------------------------------------------
    // Hash bcrypt
    // ----------------------------------------------

    const passwordHash = await bcrypt.hash(password, this.nombreRounds);

    // ----------------------------------------------
    // Cr�ation utilisateur
    // ----------------------------------------------

    const reponse = await firstValueFrom(
      this.usersClient.send(
        {
          cmd: 'users.create',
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

      message: 'Compte cr�� avec succ�s.',
    };
  }

  // ==================================================
  // CONNEXION
  // ==================================================

  async connecter(payload: ConnexionPayload) {
    const email = payload.email?.trim().toLowerCase();

    const password = payload.password;

    // ----------------------------------------------
    // Validation email
    // ----------------------------------------------

    if (!email) {
      throw new RpcException('L�adresse courriel est obligatoire.');
    }

    const formatEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!formatEmail.test(email)) {
      throw new RpcException('L�adresse courriel est invalide.');
    }

    // ----------------------------------------------
    // Validation mot de passe
    // ----------------------------------------------

    if (typeof password !== 'string' || !password) {
      throw new RpcException('Le mot de passe est obligatoire.');
    }

    // ----------------------------------------------
    // Recherche utilisateur
    // ----------------------------------------------

    const utilisateur = await firstValueFrom(
      this.usersClient.send<UtilisateurAuthentification | null>(
        {
          cmd: 'users.findForAuth',
        },
        {
          email,
        },
      ),
    );

    if (!utilisateur) {
      throw new RpcException('Adresse courriel ou mot de passe incorrect.');
    }

    // ----------------------------------------------
    // V�rification compte actif
    // ----------------------------------------------

    if (!utilisateur.estActif) {
      throw new RpcException('Ce compte utilisateur est d�sactiv�.');
    }

    // ----------------------------------------------
    // V�rification hash
    // ----------------------------------------------

    if (!utilisateur.passwordHash) {
      throw new RpcException(
        'Impossible de v�rifier les informations de connexion.',
      );
    }

    // ----------------------------------------------
    // Comparaison bcrypt
    // ----------------------------------------------

    const motDePasseValide = await bcrypt.compare(
      password,
      utilisateur.passwordHash,
    );

    if (!motDePasseValide) {
      throw new RpcException('Adresse courriel ou mot de passe incorrect.');
    }

    // ----------------------------------------------
    // Mise � jour de la derni�re connexion
    // ----------------------------------------------

    await firstValueFrom(
      this.usersClient.send(
        {
          cmd: 'users.updateLastLogin',
        },
        {
          id: utilisateur.id,
        },
      ),
    );

    // ----------------------------------------------
    // G�n�ration Access Token
    // ----------------------------------------------

    const accessTokenExpiresIn = (process.env.JWT_ACCESS_EXPIRES_IN ??
      '15m') as StringValue;

    const accessToken = await this.jwtService.signAsync(
      {
        sub: utilisateur.id,

        email: utilisateur.email,

        role: utilisateur.role,

        type: 'access',
      },
      {
        secret:
          process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret-a-remplacer',

        expiresIn: accessTokenExpiresIn,
      },
    );

    // ----------------------------------------------
    // Configuration Refresh Token
    // ----------------------------------------------

    const refreshSecret = process.env.JWT_REFRESH_SECRET;

    if (!refreshSecret) {
      throw new RpcException(
        'La configuration JWT_REFRESH_SECRET est manquante.',
      );
    }

    const refreshTokenExpiresIn = (process.env.JWT_REFRESH_EXPIRES_IN ??
      '7d') as StringValue;

    // ----------------------------------------------
    // G�n�ration Refresh Token
    // ----------------------------------------------

    const refreshToken = await this.jwtService.signAsync(
      {
        sub: utilisateur.id,

        email: utilisateur.email,

        role: utilisateur.role,

        type: 'refresh',
      },
      {
        secret: refreshSecret,

        expiresIn: refreshTokenExpiresIn,
      },
    );

    // ----------------------------------------------
    // R�cup�ration expiration du Refresh Token
    // ----------------------------------------------

    const refreshPayload = this.jwtService.decode(refreshToken);

    if (!refreshPayload?.exp) {
      throw new RpcException(
        'Impossible de d�terminer l�expiration du jeton de rafra�chissement.',
      );
    }

    const expiresAt = new Date(refreshPayload.exp * 1000);

    // ----------------------------------------------
    // Hash SHA-256 du Refresh Token
    // ----------------------------------------------

    const refreshTokenHash = this.hacherRefreshToken(refreshToken);

    // ----------------------------------------------
    // Sauvegarde dans PostgreSQL
    // ----------------------------------------------

    await this.prisma.refreshToken.create({
      data: {
        token: refreshTokenHash,

        userId: utilisateur.id,

        expiresAt,
      },
    });

    // ----------------------------------------------
    // Retirer passwordHash de la r�ponse
    // ----------------------------------------------

    const { passwordHash, ...utilisateurSansMotDePasse } = utilisateur;

    return {
      utilisateur: utilisateurSansMotDePasse,

      accessToken,

      refreshToken,

      accessTokenExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',

      refreshTokenExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',

      message: 'Connexion r�ussie.',
    };
  }

  // ==================================================
  // RAFRA�CHISSEMENT DE L'ACCESS TOKEN
  // ==================================================

  async rafraichir(payload: RafraichissementPayload) {
    const refreshToken = payload.refreshToken?.trim();

    // ----------------------------------------------
    // V�rification pr�sence du token
    // ----------------------------------------------

    if (!refreshToken) {
      throw new RpcException('Le jeton de rafra�chissement est obligatoire.');
    }

    // ----------------------------------------------
    // Secret Refresh Token
    // ----------------------------------------------

    const refreshSecret = process.env.JWT_REFRESH_SECRET;

    if (!refreshSecret) {
      throw new RpcException(
        'La configuration JWT_REFRESH_SECRET est manquante.',
      );
    }

    // ----------------------------------------------
    // V�rifier signature + expiration JWT
    // ----------------------------------------------

    let jwtPayload: JwtRefreshPayload;

    try {
      jwtPayload = await this.jwtService.verifyAsync<JwtRefreshPayload>(
        refreshToken,
        {
          secret: refreshSecret,
        },
      );
    } catch {
      throw new RpcException(
        'Le jeton de rafra�chissement est invalide ou expir�.',
      );
    }

    // ----------------------------------------------
    // V�rifier type refresh
    // ----------------------------------------------

    if (jwtPayload.type !== 'refresh') {
      throw new RpcException('Le type de jeton est invalide.');
    }

    // ----------------------------------------------
    // V�rifier userId
    // ----------------------------------------------

    const userId = Number(jwtPayload.sub);

    if (!Number.isInteger(userId) || userId <= 0) {
      throw new RpcException('Le jeton de rafra�chissement est invalide.');
    }

    // ----------------------------------------------
    // Hash du token re�u
    // ----------------------------------------------

    const refreshTokenHash = this.hacherRefreshToken(refreshToken);

    // ----------------------------------------------
    // Recherche dans PostgreSQL
    // ----------------------------------------------

    const tokenEnregistre = await this.prisma.refreshToken.findUnique({
      where: {
        token: refreshTokenHash,
      },
    });

    if (!tokenEnregistre) {
      throw new RpcException('Le jeton de rafra�chissement est invalide.');
    }

    // ----------------------------------------------
    // V�rifier propri�taire du token
    // ----------------------------------------------

    if (tokenEnregistre.userId !== userId) {
      throw new RpcException('Le jeton de rafra�chissement est invalide.');
    }

    // ----------------------------------------------
    // V�rifier r�vocation
    // ----------------------------------------------

    if (tokenEnregistre.revokedAt) {
      throw new RpcException('Le jeton de rafra�chissement a �t� r�voqu�.');
    }

    // ----------------------------------------------
    // V�rifier expiration en base
    // ----------------------------------------------

    if (tokenEnregistre.expiresAt <= new Date()) {
      throw new RpcException('Le jeton de rafra�chissement est expir�.');
    }

    // ----------------------------------------------
    // R�cup�rer l'utilisateur
    // ----------------------------------------------

    const utilisateur = await firstValueFrom(
      this.usersClient.send<UtilisateurAuthentification | null>(
        {
          cmd: 'users.findForAuth',
        },
        {
          email: jwtPayload.email,
        },
      ),
    );

    if (!utilisateur) {
      throw new RpcException('Utilisateur introuvable.');
    }

    // ----------------------------------------------
    // V�rification correspondance utilisateur
    // ----------------------------------------------

    if (utilisateur.id !== userId) {
      throw new RpcException('Le jeton de rafra�chissement est invalide.');
    }

    // ----------------------------------------------
    // V�rification utilisateur actif
    // ----------------------------------------------

    if (!utilisateur.estActif) {
      throw new RpcException('Ce compte utilisateur est d�sactiv�.');
    }

    // ----------------------------------------------
    // G�n�rer nouvel Access Token
    // ----------------------------------------------

    const accessTokenExpiresIn = (process.env.JWT_ACCESS_EXPIRES_IN ??
      '15m') as StringValue;

    const accessToken = await this.jwtService.signAsync(
      {
        sub: utilisateur.id,

        email: utilisateur.email,

        role: utilisateur.role,

        type: 'access',
      },
      {
        secret:
          process.env.JWT_ACCESS_SECRET ?? 'dev-access-secret-a-remplacer',

        expiresIn: accessTokenExpiresIn,
      },
    );

    return {
      accessToken,

      accessTokenExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',

      message: 'Jeton d�acc�s renouvel� avec succ�s.',
    };
  }

  // ==================================================
  // D�CONNEXION
  // ==================================================

  async deconnecter(payload: DeconnexionPayload) {
    const refreshToken = payload.refreshToken?.trim();

    // ----------------------------------------------
    // V�rification pr�sence du token
    // ----------------------------------------------

    if (!refreshToken) {
      throw new RpcException('Le jeton de rafra�chissement est obligatoire.');
    }

    // ----------------------------------------------
    // Hash du Refresh Token
    // ----------------------------------------------

    const refreshTokenHash = this.hacherRefreshToken(refreshToken);

    // ----------------------------------------------
    // Recherche du token en base
    // ----------------------------------------------

    const tokenEnregistre = await this.prisma.refreshToken.findUnique({
      where: {
        token: refreshTokenHash,
      },
    });

    if (!tokenEnregistre) {
      throw new RpcException('Le jeton de rafra�chissement est invalide.');
    }

    // ----------------------------------------------
    // V�rifier s'il est d�j� r�voqu�
    // ----------------------------------------------

    if (tokenEnregistre.revokedAt) {
      return {
        message: 'Session d�j� d�connect�e.',
      };
    }

    // ----------------------------------------------
    // R�voquer le Refresh Token
    // ----------------------------------------------

    await this.prisma.refreshToken.update({
      where: {
        token: refreshTokenHash,
      },

      data: {
        revokedAt: new Date(),
      },
    });

    return {
      message: 'D�connexion r�ussie.',
    };
  }

  // ==================================================
  // HASH DU REFRESH TOKEN
  // ==================================================

  private hacherRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
