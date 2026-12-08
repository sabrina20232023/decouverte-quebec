import { AuthServiceController } from './auth-service.controller';
import { AuthServiceService } from './auth-service.service';

describe('AuthServiceController', () => {
    let controller: AuthServiceController;

    const authServiceMock = {
        getHealth: jest.fn(),
        inscrire: jest.fn(),
        connecter: jest.fn(),
        rafraichir: jest.fn(),
        deconnecter: jest.fn(),
    };

    beforeEach(() => {
        controller = new AuthServiceController(
            authServiceMock as unknown as AuthServiceService,
        );

        jest.clearAllMocks();
    });

    it('retourne le statut du service', () => {
        const sante = { service: 'auth-service', status: 'ok' };
        authServiceMock.getHealth.mockReturnValue(sante);

        expect(controller.getHealth()).toEqual(sante);
        expect(authServiceMock.getHealth).toHaveBeenCalledTimes(1);
    });

    it('transmet l inscription au service', async () => {
        const payload = {
            email: 'test@example.com',
            password: 'MotDePasse123!',
            prenom: 'Sabrina',
            nom: 'Ouali',
        };
        authServiceMock.inscrire.mockResolvedValue({ id: 1 });

        await controller.inscrire(payload as never);

        expect(authServiceMock.inscrire).toHaveBeenCalledWith(payload);
    });

    it('transmet la connexion au service', async () => {
        const payload = {
            email: 'test@example.com',
            password: 'MotDePasse123!',
        };
        authServiceMock.connecter.mockResolvedValue({ accessToken: 'jeton' });

        await controller.connecter(payload as never);

        expect(authServiceMock.connecter).toHaveBeenCalledWith(payload);
    });

    it('transmet le rafraichissement du jeton au service', async () => {
        const payload = { refreshToken: 'refresh' };
        authServiceMock.rafraichir.mockResolvedValue({ accessToken: 'neuf' });

        await controller.rafraichir(payload as never);

        expect(authServiceMock.rafraichir).toHaveBeenCalledWith(payload);
    });

    it('transmet la deconnexion au service', async () => {
        const payload = { refreshToken: 'refresh' };
        authServiceMock.deconnecter.mockResolvedValue({ ok: true });

        await controller.deconnecter(payload as never);

        expect(authServiceMock.deconnecter).toHaveBeenCalledWith(payload);
    });
});