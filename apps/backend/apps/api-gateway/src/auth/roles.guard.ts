import {
    CanActivate,
    ExecutionContext,
    ForbiddenException,
    Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import {
    ROLES_KEY,
} from './roles.decorator';

@Injectable()
export class RolesGuard
    implements CanActivate {
    constructor(
        private readonly reflector:
            Reflector,
    ) { }

    canActivate(
        context: ExecutionContext,
    ): boolean {
        const rolesRequis =
            this.reflector.getAllAndOverride<
                string[]
            >(
                ROLES_KEY,
                [
                    context.getHandler(),
                    context.getClass(),
                ],
            );

        if (
            !rolesRequis ||
            rolesRequis.length === 0
        ) {
            return true;
        }

        const request =
            context.switchToHttp()
                .getRequest<{
                    user?: {
                        userId: number;
                        email: string;
                        role: string;
                    };
                }>();

        const utilisateur =
            request.user;

        if (!utilisateur) {
            throw new ForbiddenException(
                'Utilisateur non authentifié.',
            );
        }

        const autorise =
            rolesRequis.includes(
                utilisateur.role,
            );

        if (!autorise) {
            throw new ForbiddenException(
                'Vous n’avez pas les permissions nécessaires pour accéder à cette ressource.',
            );
        }

        return true;
    }
}