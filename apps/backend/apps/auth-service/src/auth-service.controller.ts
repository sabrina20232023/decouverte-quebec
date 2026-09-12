import {
    Controller,
} from '@nestjs/common';
import {
    MessagePattern,
    Payload,
} from '@nestjs/microservices';
import {
    AuthServiceService,
} from './auth-service.service';
import type {
    ConnexionPayload,
    DeconnexionPayload,
    InscriptionPayload,
    RafraichissementPayload,
} from './auth-service.service';
@Controller()
export class AuthServiceController {
    constructor(
        private readonly authService:
            AuthServiceService,
    ) { }
    // ==================================================
    // HEALTH
    // ==================================================
    @MessagePattern({
        cmd: 'auth.health',
    })
    getHealth() {
        return this.authService
            .getHealth();
    }
    // ==================================================
    // INSCRIPTION
    // ==================================================
    @MessagePattern({
        cmd: 'auth.register',
    })
    inscrire(
        @Payload()
        payload: InscriptionPayload,
    ) {
        return this.authService
            .inscrire(
                payload,
            );
    }
    // ==================================================
    // CONNEXION
    // ==================================================
    @MessagePattern({
        cmd: 'auth.login',
    })
    connecter(
        @Payload()
        payload: ConnexionPayload,
    ) {
        return this.authService
            .connecter(
                payload,
            );
    }
    // ==================================================
    // RAFRAÎCHISSEMENT TOKEN
    // ==================================================
    @MessagePattern({
        cmd: 'auth.refresh',
    })
    rafraichir(
        @Payload()
        payload: RafraichissementPayload,
    ) {
        return this.authService
            .rafraichir(
                payload,
            );
    }
    // ==================================================
    // DÉCONNEXION
    // ==================================================
    @MessagePattern({
        cmd: 'auth.logout',
    })
    deconnecter(
        @Payload()
        payload: DeconnexionPayload,
    ) {
        return this.authService
            .deconnecter(payload);
    }
}