import {
    ArgumentsHost,
    Catch,
    ExceptionFilter,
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
        const ctx = host.switchToHttp();

        const response =
            ctx.getResponse<Response>();

        const erreur =
            exception as {
                message?: string;
                error?: {
                    message?: string;
                };
            };

        const message =
            erreur?.error?.message ??
            erreur?.message ??
            'Une erreur est survenue.';

        const messageNormalise =
            message.toLowerCase();

        let status =
            HttpStatus.BAD_REQUEST;

        if (
            messageNormalise.includes(
                'refresh token',
            ) ||
            messageNormalise.includes(
                'mot de passe',
            ) ||
            messageNormalise.includes(
                'non autorisé',
            )
        ) {
            status =
                HttpStatus.UNAUTHORIZED;
        }

        response.status(status).json({
            statusCode: status,
            message,
        });
    }
}