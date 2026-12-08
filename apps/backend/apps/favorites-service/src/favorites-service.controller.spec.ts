import { FavoritesServiceController } from './favorites-service.controller';
import { FavoritesServiceService } from './favorites-service.service';

describe('FavoritesServiceController', () => {
    let controller: FavoritesServiceController;

    const favoritesServiceMock = {
        ajouterFavori: jest.fn(),
        listerFavoris: jest.fn(),
        supprimerFavori: jest.fn(),
        estFavori: jest.fn(),
    };

    beforeEach(() => {
        controller = new FavoritesServiceController(
            favoritesServiceMock as unknown as FavoritesServiceService,
        );

        jest.clearAllMocks();
    });

    it('retourne le statut du service', () => {
        const result = controller.health();

        expect(result.service).toBe('favorites-service');
        expect(result.status).toBe('ok');
        expect(result.timestamp).toBeDefined();
    });

    it('ajoute un lieu aux favoris', async () => {
        favoritesServiceMock.ajouterFavori.mockResolvedValue({ id: 1 });

        await controller.ajouterFavori({ userId: 2, placeId: 5 });

        expect(favoritesServiceMock.ajouterFavori).toHaveBeenCalledWith(2, 5);
    });

    it('liste les favoris d un utilisateur', async () => {
        favoritesServiceMock.listerFavoris.mockResolvedValue([]);

        await controller.listerFavoris({ userId: 2 });

        expect(favoritesServiceMock.listerFavoris).toHaveBeenCalledWith(2);
    });

    it('supprime un favori', async () => {
        favoritesServiceMock.supprimerFavori.mockResolvedValue({ ok: true });

        await controller.supprimerFavori({ userId: 2, placeId: 5 });

        expect(favoritesServiceMock.supprimerFavori).toHaveBeenCalledWith(2, 5);
    });

    it('verifie si un lieu est favori', async () => {
        favoritesServiceMock.estFavori.mockResolvedValue(true);

        await controller.estFavori({ userId: 2, placeId: 5 });

        expect(favoritesServiceMock.estFavori).toHaveBeenCalledWith(2, 5);
    });
});