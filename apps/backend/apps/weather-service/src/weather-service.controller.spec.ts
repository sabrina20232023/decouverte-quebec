import { Test, TestingModule } from '@nestjs/testing';

import { WeatherServiceController } from './weather-service.controller';
import { WeatherServiceService } from './weather-service.service';

describe('WeatherServiceController', () => {
  let controller: WeatherServiceController;

  let weatherService: {
    obtenirMeteoActuelle: jest.Mock;
    obtenirPrevisions: jest.Mock;
    obtenirMeteoComplete: jest.Mock;
  };

  beforeEach(async () => {
    weatherService = {
      obtenirMeteoActuelle: jest.fn(),

      obtenirPrevisions: jest.fn(),

      obtenirMeteoComplete: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [WeatherServiceController],

      providers: [
        {
          provide: WeatherServiceService,

          useValue: weatherService,
        },
      ],
    }).compile();

    controller = module.get<WeatherServiceController>(WeatherServiceController);
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  // ==================================================
  // HEALTH
  // ==================================================

  it('retourne le statut du Weather Service', () => {
    const resultat = controller.getHealth();

    expect(resultat.service).toBe('weather-service');

    expect(resultat.status).toBe('ok');

    expect(resultat.timestamp).toBeDefined();
  });

  // ==================================================
  // M�T�O ACTUELLE
  // ==================================================

  it('transmet les coordonn�es au service pour la m�t�o actuelle', async () => {
    const reponse = {
      temperature: 20,
      condition: 'Clear',
    };

    weatherService.obtenirMeteoActuelle.mockResolvedValue(reponse);

    const resultat = await controller.obtenirMeteoActuelle({
      latitude: 46.8139,

      longitude: -71.208,
    });

    expect(weatherService.obtenirMeteoActuelle).toHaveBeenCalledWith(
      46.8139,
      -71.208,
    );

    expect(resultat).toEqual(reponse);
  });

  // ==================================================
  // PR�VISIONS AVEC PLACE ID
  // ==================================================

  it('transmet latitude, longitude et placeId pour les pr�visions', async () => {
    const reponse = [
      {
        date: '2026-08-22',

        condition: 'Clear',
      },
    ];

    weatherService.obtenirPrevisions.mockResolvedValue(reponse);

    const resultat = await controller.obtenirPrevisions({
      latitude: 46.8139,

      longitude: -71.208,

      placeId: 1,
    });

    expect(weatherService.obtenirPrevisions).toHaveBeenCalledWith(
      46.8139,
      -71.208,
      1,
    );

    expect(resultat).toEqual(reponse);
  });

  // ==================================================
  // PR�VISIONS SANS PLACE ID
  // ==================================================

  it('accepte une demande de pr�visions sans placeId', async () => {
    weatherService.obtenirPrevisions.mockResolvedValue([]);

    await controller.obtenirPrevisions({
      latitude: 46.8139,

      longitude: -71.208,
    });

    expect(weatherService.obtenirPrevisions).toHaveBeenCalledWith(
      46.8139,
      -71.208,
      undefined,
    );
  });

  // ==================================================
  // M�T�O COMPL�TE
  // ==================================================

  it('transmet les coordonn�es et placeId pour la m�t�o compl�te', async () => {
    const reponse = {
      actuelle: {
        temperature: 20,
      },

      previsions: [],
    };

    weatherService.obtenirMeteoComplete.mockResolvedValue(reponse);

    const resultat = await controller.obtenirMeteoComplete({
      latitude: 46.8139,

      longitude: -71.208,

      placeId: 5,
    });

    expect(weatherService.obtenirMeteoComplete).toHaveBeenCalledWith(
      46.8139,
      -71.208,
      5,
    );

    expect(resultat).toEqual(reponse);
  });
});
