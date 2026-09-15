import {
    Injectable,
} from '@nestjs/common';
import {
    PassportStrategy,
} from '@nestjs/passport';
import {
    ExtractJwt,
    Strategy,
} from 'passport-jwt';

@Injectable()
export class JwtStrategy extends PassportStrategy(
    Strategy,
) {
    constructor() {
        const jwtAccessSecret =
            process.env.JWT_ACCESS_SECRET;

        if (!jwtAccessSecret) {
            throw new Error(
                'La variable JWT_ACCESS_SECRET est manquante.',
            );
        }

        super({
            jwtFromRequest:
                ExtractJwt
                    .fromAuthHeaderAsBearerToken(),

            ignoreExpiration:
                false,

            secretOrKey:
                jwtAccessSecret,
        });
    }

    async validate(
        payload: {
            sub: number;
            email: string;
            role: string;
            type?: string;
        },
    ) {
        return {
            userId:
                payload.sub,

            email:
                payload.email,

            role:
                payload.role,
        };
    }
}