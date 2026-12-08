/**
 * Doublure de @nestjs/jwt pour Jest uniquement.
 * Le vrai module est publie en ESM et Jest ne sait pas le charger.
 * Elle est branchee par "moduleNameMapper" dans package.json.
 * Les tests fournissent leur propre faux JwtService.
 */

export class JwtService {
    signAsync(): Promise<string> {
        return Promise.resolve('jeton-de-test');
    }

    verifyAsync(): Promise<Record<string, unknown>> {
        return Promise.resolve({});
    }
}

export class JwtModule {
    static register(): typeof JwtModule {
        return JwtModule;
    }

    static registerAsync(): typeof JwtModule {
        return JwtModule;
    }
}