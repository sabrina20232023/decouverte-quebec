import { UsersServiceController } from './users-service.controller';
import { UsersServiceService } from './users-service.service';

describe('UsersServiceController', () => {
    let controller: UsersServiceController;

    const usersServiceMock = {
        creerUtilisateur: jest.fn(),
        trouverParId: jest.fn(),
        trouverParEmail: jest.fn(),
        modifierUtilisateur: jest.fn(),
    };

    beforeEach(() => {
        controller = new UsersServiceController(
            usersServiceMock as unknown as UsersServiceService,
        );

        jest.clearAllMocks();
    });

    it('retourne le statut du service', () => {
        const result = controller.getHealth();

        expect(result.service).toBe('users-service');
        expect(result.status).toBe('ok');
        expect(result.timestamp).toBeDefined();
    });

    it('recherche un utilisateur par identifiant numerique', async () => {
        usersServiceMock.trouverParId.mockResolvedValue({ id: 7 });

        await controller.trouverParId({ id: '7' as unknown as number });

        expect(usersServiceMock.trouverParId).toHaveBeenCalledWith(7);
    });

    it('recherche un utilisateur par courriel', async () => {
        usersServiceMock.trouverParEmail.mockResolvedValue({ id: 1 });

        await controller.trouverParEmail({ email: 'test@example.com' });

        expect(usersServiceMock.trouverParEmail).toHaveBeenCalledWith(
            'test@example.com',
        );
    });

    it('transmet les champs modifiables du profil', async () => {
        usersServiceMock.modifierUtilisateur.mockResolvedValue({ id: 3 });

        await controller.modifierUtilisateur({
            id: 3,
            prenom: 'Sabrina',
            nom: 'Ouali',
            displayName: 'Sabrina',
            avatarUrl: null,
        } as never);

        expect(usersServiceMock.modifierUtilisateur).toHaveBeenCalledWith(3, {
            prenom: 'Sabrina',
            nom: 'Ouali',
            displayName: 'Sabrina',
            avatarUrl: null,
        });
    });
});