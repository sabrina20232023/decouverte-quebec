import 'dotenv/config';

import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
    DocumentBuilder,
    SwaggerModule,
} from '@nestjs/swagger';

import { ApiGatewayModule } from './api-gateway.module';
import {
    RpcToHttpExceptionFilter,
} from './filters/rpc-to-http-exception.filter';

async function bootstrap(): Promise<void> {
    const app = await NestFactory.create(
        ApiGatewayModule,
    );

    const port = Number(
        process.env.API_GATEWAY_PORT ?? 3001,
    );

    if (
        !Number.isInteger(port) ||
        port <= 0
    ) {
        throw new Error(
            'La variable API_GATEWAY_PORT doit contenir un port valide.',
        );
    }

    const frontendUrls = (
        process.env.FRONTEND_URL ??
        'http://localhost:3000'
    )
        .split(',')
        .map(
            (url) =>
                url.trim(),
        )
        .filter(Boolean);

    // ==================================================
    // CORS
    // ==================================================

    app.enableCors({
        origin:
            frontendUrls,
        credentials:
            true,
    });

    // ==================================================
    // VALIDATION GLOBALE
    // ==================================================

    app.useGlobalPipes(
        new ValidationPipe({
            transform:
                true,
            whitelist:
                true,
            forbidNonWhitelisted:
                true,
            transformOptions: {
                enableImplicitConversion:
                    true,
            },
        }),
    );

    // ==================================================
    // GESTION DES ERREURS RPC
    // ==================================================

    app.useGlobalFilters(
        new RpcToHttpExceptionFilter(),
    );

    // ==================================================
    // SWAGGER
    // ==================================================

    const swaggerConfig =
        new DocumentBuilder()
            .setTitle(
                'Découverte Québec API',
            )
            .setDescription(
                'Documentation de l’API du projet Découverte Québec',
            )
            .setVersion(
                '1.0',
            )
            .addBearerAuth(
                {
                    type:
                        'http',
                    scheme:
                        'bearer',
                    bearerFormat:
                        'JWT',
                    in:
                        'header',
                },
                'access-token',
            )
            .addTag(
                'Santé',
            )
            .addTag(
                'Lieux',
            )
            .addTag(
                'Régions',
            )
            .addTag(
                'Authentification',
            )
            .addTag(
                'Utilisateurs',
            )
            .build();

    const swaggerDocument =
        SwaggerModule.createDocument(
            app,
            swaggerConfig,
        );

    SwaggerModule.setup(
        'api/docs',
        app,
        swaggerDocument,
    );

    // ==================================================
    // DÉMARRAGE
    // ==================================================

    await app.listen(
        port,
        '0.0.0.0',
    );

    console.log(
        `API Gateway actif sur http://localhost:${port}`,
    );

    console.log(
        `Swagger disponible sur http://localhost:${port}/api/docs`,
    );
}

void bootstrap().catch(
    (
        error:
            unknown,
    ) => {
        console.error(
            'Erreur au démarrage de l’API Gateway :',
            error,
        );

        process.exit(1);
    },
);