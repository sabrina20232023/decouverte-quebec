
export interface WeatherWind {
    vitesseMetresSeconde: number;
    vitesseKmHeure: number;
    directionDegres: number;
    rafalesMetresSeconde: number | null;
    rafalesKmHeure: number | null;
}

export interface CurrentWeather {
    latitude: number;
    longitude: number;
    fuseauHoraire: string;
    dateObservation: string;
    temperature: number;
    temperatureRessentie: number;
    condition: string;
    description: string;
    icone: string | null;
    iconeUrl: string | null;
    humidite: number;
    pression: number;
    nuages: number;
    visibiliteMetres: number | null;
    vent: WeatherWind;
    leverSoleil: string | null;
    coucherSoleil: string | null;
    indiceUV: number | null;
}

export interface DailyWeatherForecast {
    date: string;
    resume: string | null;
    temperature: {
        matin: number;
        jour: number;
        soir: number;
        nuit: number;
        minimum: number;
        maximum: number;
    };
    temperatureRessentie: {
        matin: number;
        jour: number;
        soir: number;
        nuit: number;
    };
    condition: string;
    description: string;
    icone: string | null;
    iconeUrl: string | null;
    probabilitePrecipitation: number;
    pluieMillimetres: number;
    neigeMillimetres: number;
    humidite: number;
    pression: number;
    nuages: number;
    vent: WeatherWind;
    leverSoleil: string | null;
    coucherSoleil: string | null;
    indiceUV: number | null;
}

export interface CompleteWeather {
    fournisseur: "OpenWeather";
    latitude: number;
    longitude: number;
    fuseauHoraire: string;
    actuelle: CurrentWeather;
    previsions: DailyWeatherForecast[];
}
