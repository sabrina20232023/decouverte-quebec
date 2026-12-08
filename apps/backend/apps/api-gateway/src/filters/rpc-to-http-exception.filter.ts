
import {
    ArgumentsHost,
    Catch,
    ExceptionFilter,
    HttpException,
    HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class RpcToHttpExceptionFilter
    implements ExceptionFilter {
    catch(
        exception: unknown,
        host: ArgumentsHost,
    ): void {
        const response = host
            .switchToHttp()
            .getResponse<Response>();

        // Conserver les codes HTTP natifs de NestJS.
        if (exception instanceof HttpException) {
            const status = exception.getStatus();
            const contenu = exception.getResponse();

            response.status(status).json(
                typeof contenu === 'string'
                    ? {
                        statusCode: status,
                        message: contenu,
                    }
                    : contenu,
            );
            return;
        }

        // Convertir les erreurs provenant des microservices.
        const erreur = exception as {
            status?: unknown;
            statusCode?: unknown;
            message?: unknown;
            error?: {
                status?: unknown;
                statusCode?: unknown;
                message?: unknown;
            };
        } | null;

        const valeurStatus =
            erreur?.statusCode ??
            erreur?.status ??
            erreur?.error?.statusCode ??
            erreur?.error?.status;

        const messageBrut =
            erreur?.error?.message ??
            erreur?.message;

        const message =
            typeof messageBrut === 'string'
                ? messageBrut
                : 'Une erreur est survenue.';

        const statusExplicite =
            typeof valeurStatus === 'number' &&
                Number.isInteger(valeurStatus) &&
                valeurStatus >= 400 &&
                valeurStatus <= 599
                ? valeurStatus
                : null;

        const messageNormalise =
            message.toLowerCase();

        let status =
            statusExplicite ??
            HttpStatus.BAD_REQUEST;

        if (statusExplicite === null) {
            if (
                messageNormalise.includes('unauthorized') ||
                messageNormalise.includes('non autorisé') ||
                messageNormalise.includes('refresh token') ||
                messageNormalise.includes('mot de passe')
            ) {
                status = HttpStatus.UNAUTHORIZED;
            } else if (
                messageNormalise.includes('forbidden') ||
                messageNormalise.includes('accès interdit')
            ) {
                status = HttpStatus.FORBIDDEN;
            }
        }

        response.status(status).json({
            statusCode: status,
            message,
        });
    }
}
