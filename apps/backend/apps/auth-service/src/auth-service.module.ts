import { Module } from '@nestjs/common';
import {
    ClientsModule,
    Transport,
} from '@nestjs/microservices';
import { JwtModule } from '@nestjs/jwt';
import type { StringValue } from 'ms';

import { AuthServiceController } from './auth-service.controller';
import { AuthServiceService } from './auth-service.service';

import { PrismaModule } from '../../common/prisma/prisma.module';

@Module({
    imports: [
        PrismaModule,

        JwtModule.register({
            secret:
                process.env.JWT_ACCESS_SECRET ??
                'dev-secret-a-remplacer',

            signOptions: {
                expiresIn: (
                    process.env.JWT_ACCESS_EXPIRES_IN ??
                    '15m'
                ) as StringValue,
            },
        }),

        ClientsModule.register([
            {
                name: 'USERS_SERVICE',
                transport: Transport.TCP,
                options: {
                    host:
                        process.env.USERS_SERVICE_HOST ??
                        '127.0.0.1',
                    port: Number(
                        process.env.USERS_SERVICE_PORT ??
                        4002,
                    ),
                },
            },
        ]),
    ],

    controllers: [
        AuthServiceController,
    ],

    providers: [
        AuthServiceService,
    ],
})
export class AuthServiceModule { }