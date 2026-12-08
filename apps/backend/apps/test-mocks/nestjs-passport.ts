/**
 * Doublure de @nestjs/passport pour Jest uniquement.
 * Le vrai module est publie en ESM et Jest ne sait pas le charger.
 * Elle est branchee par "moduleNameMapper" dans package.json.
 */

export function AuthGuard(_type?: string | string[]) {
    return class MockAuthGuard {
        canActivate(): boolean {
            return true;
        }
    };
}

export function PassportStrategy(_strategy: unknown, _name?: string) {
    return class MockPassportStrategy { };
}