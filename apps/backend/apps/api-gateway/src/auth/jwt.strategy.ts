import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import {
    ExtractJwt,
    Strategy,
} from 'passport-jwt';

@Injectable()
export class JwtStrategy extends PassportStrategy(
    Strategy,
) {
    constructor() {
        super({
            jwtFromRequest:
                ExtractJwt.fromAuthHeaderAsBearerToken(),
            ignoreExpiration: false,
            secretOrKey:
                process.env.JWT_ACCESS_SECRET ??
                '2cd3d77f2f9e1a1e9262b621c7e48334b8ab3c0e6427b47c72b086e5005e8537ae50bf3cddfed089ccd2f283b6ac348752e33dc25c62be24d794204cc428371a',
        });
    }

    async validate(payload: {
        sub: number;
        email: string;
        role: string;
    }) {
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