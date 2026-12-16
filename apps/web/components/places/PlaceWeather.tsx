"use client";

import { useEffect, useState } from "react";

import {
    getCurrentWeather,
    getWeatherForecast,
} from "@/lib/weather";

import type {
    CurrentWeather,
    DailyWeatherForecast,
} from "@/types/weather";

interface PlaceWeatherProps {
    latitude: number | null | undefined;
    longitude: number | null | undefined;
}

function formaterTemperature(valeur: number): string {
    return `${Math.round(valeur)} °C`;
}

function formaterTemperatureOptionnelle(
    valeur: number | null | undefined,
): string {
    return typeof valeur === "number" && Number.isFinite(valeur)
        ? formaterTemperature(valeur)
        : "—";
}

function formaterValeur(
    valeur: number | null | undefined,
    unite: string,
): string {
    return typeof valeur === "number" && Number.isFinite(valeur)
        ? `${Math.round(valeur)}${unite}`
        : "—";
}

function formaterMillimetres(
    valeur: number | null | undefined,
): string {
    if (typeof valeur !== "number" || !Number.isFinite(valeur)) {
        return "—";
    }

    if (valeur <= 0) {
        return "Aucune";
    }

    return `${valeur.toLocaleString("fr-CA", {
        maximumFractionDigits: 1,
    })} mm`;
}

function formaterJour(date: string): string {
    const [annee, mois, jour] = date.split("-").map(Number);

    const dateLocale = new Date(
        Date.UTC(annee, mois - 1, jour, 12),
    );

    return new Intl.DateTimeFormat("fr-CA", {
        weekday: "short",
        timeZone: "UTC",
    }).format(dateLocale);
}

function formaterDate(date: string): string {
    const [annee, mois, jour] = date.split("-").map(Number);

    const dateLocale = new Date(
        Date.UTC(annee, mois - 1, jour, 12),
    );

    return new Intl.DateTimeFormat("fr-CA", {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
    }).format(dateLocale);
}

function formaterDateLongue(date: string): string {
    const [annee, mois, jour] = date.split("-").map(Number);

    const dateLocale = new Date(
        Date.UTC(annee, mois - 1, jour, 12),
    );

    return new Intl.DateTimeFormat("fr-CA", {
        weekday: "long",
        day: "numeric",
        month: "long",
        timeZone: "UTC",
    }).format(dateLocale);
}

function WeatherInfo({
    icon,
    label,
    value,
}: {
    icon: string;
    label: string;
    value: string;
}) {
    return (
        <div className="rounded-2xl border border-white bg-white/90 p-3 shadow-sm">
            <span className="text-lg" aria-hidden="true">
                {icon}
            </span>

            <p className="mt-2 text-xs font-medium text-slate-500">
                {label}
            </p>

            <p className="mt-1 text-sm font-bold text-slate-900">
                {value}
            </p>
        </div>
    );
}

function MiniInfo({
    label,
    value,
}: {
    label: string;
    value: string;
}) {
    return (
        <div className="rounded-xl bg-blue-50/60 px-1 py-2">
            <dt className="text-[10px] font-medium text-slate-500">
                {label}
            </dt>

            <dd className="mt-0.5 text-xs font-bold text-slate-900">
                {value}
            </dd>
        </div>
    );
}

function WeatherIcon({
    url,
    description,
    size = "large",
}: {
    url: string | null;
    description: string;
    size?: "small" | "large";
}) {
    const dimensions =
        size === "large"
            ? "h-20 w-20"
            : "h-12 w-12";

    if (!url) {
        return (
            <span
                className={size === "large" ? "text-5xl" : "text-3xl"}
                aria-label={description}
                role="img"
            >
                🌤️
            </span>
        );
    }

    return (
        // L'URL provient de notre API météo.
        // eslint-disable-next-line @next/next/no-img-element
        <img
            src={url}
            alt={description}
            width={size === "large" ? 80 : 48}
            height={size === "large" ? 80 : 48}
            className={`${dimensions} shrink-0 object-contain`}
        />
    );
}

function ForecastCard({
    forecast,
    selected,
    onSelect,
}: {
    forecast: DailyWeatherForecast;
    selected: boolean;
    onSelect: () => void;
}) {
    return (
        <button
            type="button"
            onClick={onSelect}
            aria-pressed={selected}
            aria-label={`Afficher les prévisions du ${formaterDateLongue(
                forecast.date,
            )}`}
            className={`flex w-full min-w-0 cursor-pointer flex-col items-center rounded-2xl border bg-white p-2.5 text-center shadow-sm transition hover:border-blue-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${selected
                ? "border-blue-500 ring-2 ring-blue-200"
                : "border-blue-100"
                }`}
        >
            <p className="text-xs font-bold capitalize text-slate-800">
                {formaterJour(forecast.date)}
            </p>

            <p className="mt-1 text-[10px] text-slate-400">
                {formaterDate(forecast.date)}
            </p>

            <div className="my-1">
                <WeatherIcon
                    url={forecast.iconeUrl}
                    description={forecast.description}
                    size="small"
                />
            </div>

            <p className="text-xs font-bold text-slate-900">
                {Math.round(forecast.temperature.maximum)}°
            </p>

            <p className="mt-1 text-xs text-slate-500">
                {Math.round(forecast.temperature.minimum)}°
            </p>

            <div className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-blue-600">
                <span aria-hidden="true">💧</span>
                <span>
                    {Math.round(
                        forecast.probabilitePrecipitation,
                    )} %
                </span>
            </div>
        </button>
    );
}

export default function PlaceWeather({
    latitude,
    longitude,
}: PlaceWeatherProps) {
    const validCoordinates =
        typeof latitude === "number" &&
        typeof longitude === "number" &&
        Number.isFinite(latitude) &&
        Number.isFinite(longitude) &&
        latitude >= -90 &&
        latitude <= 90 &&
        longitude >= -180 &&
        longitude <= 180;

    if (!validCoordinates) {
        return <WeatherContent validCoordinates={false} />;
    }

    return (
        <WeatherContent
            key={`${latitude},${longitude}`}
            validCoordinates
            latitude={latitude}
            longitude={longitude}
        />
    );
}

interface WeatherContentProps {
    validCoordinates: boolean;
    latitude?: number;
    longitude?: number;
}

function WeatherContent({
    validCoordinates,
    latitude,
    longitude,
}: WeatherContentProps) {
    const [weather, setWeather] =
        useState<CurrentWeather | null>(null);
    const [forecasts, setForecasts] =
        useState<DailyWeatherForecast[]>([]);
    const [selectedDate, setSelectedDate] =
        useState<string | null>(null);
    const [loading, setLoading] = useState(validCoordinates);
    const [weatherError, setWeatherError] = useState(false);
    const [forecastError, setForecastError] = useState(false);
    const [dateMessage, setDateMessage] = useState<string | null>(
        null,
    );

    // Jour affiché en détail : celui choisi, sinon le premier jour.
    const selectedForecast =
        forecasts.find(
            (forecast) => forecast.date === selectedDate,
        ) ??
        forecasts[0] ??
        null;

    // Période couverte par les prévisions (première et dernière date).
    const premiereDate = forecasts[0]?.date ?? null;
    const derniereDate =
        forecasts[forecasts.length - 1]?.date ?? null;

    function choisirDateVisite(valeur: string) {
        if (!valeur) {
            setDateMessage(null);
            return;
        }

        const trouvee = forecasts.find(
            (forecast) => forecast.date === valeur,
        );

        if (trouvee) {
            setSelectedDate(valeur);
            setDateMessage(null);
            return;
        }

        if (premiereDate && derniereDate) {
            setDateMessage(
                `Les prévisions couvrent du ${formaterDateLongue(
                    premiereDate,
                )} au ${formaterDateLongue(
                    derniereDate,
                )}. Choisissez une date dans cette période.`,
            );
        }
    }

    useEffect(() => {
        if (!validCoordinates || latitude === undefined || longitude === undefined) {
            return;
        }

        let active = true;
        const coordinates = { latitude, longitude };

        void Promise.allSettled([
            getCurrentWeather(coordinates.latitude, coordinates.longitude),
            getWeatherForecast(coordinates),
        ]).then(([currentResult, forecastResult]) => {
            if (!active) return;

            if (currentResult.status === "fulfilled") {
                setWeather(currentResult.value);
            } else {
                setWeatherError(true);
            }

            if (forecastResult.status === "fulfilled") {
                setForecasts(
                    forecastResult.value
                        .filter((forecast) => forecast.date && forecast.temperature)
                        .slice(0, 5),
                );
            } else {
                setForecastError(true);
            }

            setLoading(false);
        });

        return () => {
            active = false;
        };
    }, [latitude, longitude, validCoordinates]);

    return (
        <section className="overflow-hidden rounded-[1.5rem] border border-blue-100 bg-gradient-to-br from-blue-50 via-white to-sky-50 p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
                <div>
                    <p className="text-xs font-bold uppercase tracking-[0.15em] text-blue-500">
                        Conditions locales
                    </p>

                    <h3 className="mt-2 text-xl font-bold text-slate-950">
                        Météo sur place
                    </h3>
                </div>

                <span className="text-2xl" aria-hidden="true">
                    🌤️
                </span>
            </div>

            {!validCoordinates && (
                <p className="mt-5 text-sm leading-6 text-slate-500">
                    La météo n&apos;est pas disponible pour ce lieu,
                    car ses coordonnées sont manquantes.
                </p>
            )}

            {validCoordinates && loading && (
                <div
                    role="status"
                    className="mt-6 animate-pulse space-y-4"
                >
                    <div className="h-12 w-32 rounded-xl bg-blue-100" />
                    <div className="h-4 w-44 rounded bg-blue-100" />
                    <div className="h-16 rounded-xl bg-blue-50" />

                    <p className="text-xs text-slate-500">
                        Chargement de la météo et des prévisions...
                    </p>
                </div>
            )}

            {validCoordinates && !loading && (
                <>
                    {weather ? (
                        <>
                            <div className="mt-5 flex items-center gap-3">
                                <WeatherIcon
                                    url={weather.iconeUrl}
                                    description={weather.description}
                                />

                                <div className="min-w-0">
                                    <p className="text-4xl font-bold tracking-tight text-slate-950">
                                        {formaterTemperature(
                                            weather.temperature,
                                        )}
                                    </p>

                                    <p className="mt-1 text-sm font-semibold capitalize text-slate-600">
                                        {weather.description}
                                    </p>
                                </div>
                            </div>

                            <p className="mt-4 text-sm text-slate-600">
                                Température ressentie :{" "}
                                <span className="font-bold text-slate-900">
                                    {formaterTemperature(
                                        weather.temperatureRessentie,
                                    )}
                                </span>
                            </p>

                            <div className="mt-5 grid grid-cols-2 gap-3">
                                <WeatherInfo
                                    icon="💧"
                                    label="Humidité"
                                    value={`${weather.humidite} %`}
                                />

                                <WeatherInfo
                                    icon="💨"
                                    label="Vent"
                                    value={`${Math.round(
                                        weather.vent.vitesseKmHeure,
                                    )} km/h`}
                                />

                                <WeatherInfo
                                    icon="☁️"
                                    label="Nuages"
                                    value={`${weather.nuages} %`}
                                />

                                <WeatherInfo
                                    icon="🌡️"
                                    label="Pression"
                                    value={`${weather.pression} hPa`}
                                />
                            </div>

                            <div className="mt-5 border-t border-blue-100 pt-4">
                                <p className="text-xs leading-5 text-slate-500">
                                    Observation : {weather.dateObservation}
                                    {" · "}
                                    {weather.fuseauHoraire}
                                </p>
                            </div>
                        </>
                    ) : (
                        weatherError && (
                            <p className="mt-5 text-sm text-slate-600">
                                La météo actuelle est temporairement
                                indisponible.
                            </p>
                        )
                    )}

                    <div className="mt-6 border-t border-blue-100 pt-5">
                        <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm font-bold text-slate-950">
                                Prévisions sur 5 jours
                            </h4>

                            <span className="text-lg" aria-hidden="true">
                                📅
                            </span>
                        </div>

                        {forecasts.length > 0 ? (
                            <>
                                {premiereDate && derniereDate && (
                                    <div className="mt-4">
                                        <label
                                            htmlFor="date-visite"
                                            className="text-xs font-bold text-slate-700"
                                        >
                                            Date de visite
                                        </label>

                                        <input
                                            id="date-visite"
                                            type="date"
                                            value={
                                                selectedForecast?.date ??
                                                ""
                                            }
                                            min={premiereDate}
                                            max={derniereDate}
                                            onChange={(event) =>
                                                choisirDateVisite(
                                                    event.target.value,
                                                )
                                            }
                                            className="mt-1 w-full rounded-xl border border-blue-100 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                                        />

                                        {dateMessage && (
                                            <p
                                                role="alert"
                                                className="mt-2 text-xs leading-5 text-amber-700"
                                            >
                                                {dateMessage}
                                            </p>
                                        )}
                                    </div>
                                )}

                                <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-3">
                                    {forecasts.map((forecast) => (
                                        <ForecastCard
                                            key={forecast.date}
                                            forecast={forecast}
                                            selected={
                                                forecast.date ===
                                                selectedForecast?.date
                                            }
                                            onSelect={() => {
                                                setSelectedDate(
                                                    forecast.date,
                                                );
                                                setDateMessage(null);
                                            }}
                                        />
                                    ))}
                                </div>

                                {selectedForecast && (
                                    <div
                                        aria-live="polite"
                                        className="mt-4 rounded-2xl border border-blue-100 bg-white p-4 shadow-sm"
                                    >
                                        <p className="text-xs font-bold uppercase tracking-[0.12em] text-blue-500">
                                            {formaterDateLongue(
                                                selectedForecast.date,
                                            )}
                                        </p>

                                        <div className="mt-3 flex items-center gap-3">
                                            <WeatherIcon
                                                url={selectedForecast.iconeUrl}
                                                description={
                                                    selectedForecast.description
                                                }
                                            />

                                            <div className="min-w-0">
                                                <p className="text-sm font-semibold capitalize text-slate-700">
                                                    {selectedForecast.description}
                                                </p>

                                                <p className="mt-1 text-lg font-bold text-slate-950">
                                                    {Math.round(
                                                        selectedForecast
                                                            .temperature
                                                            .maximum,
                                                    )}
                                                    °{" "}
                                                    <span className="text-sm font-medium text-slate-500">
                                                        /{" "}
                                                        {Math.round(
                                                            selectedForecast
                                                                .temperature
                                                                .minimum,
                                                        )}
                                                        °
                                                    </span>
                                                </p>

                                                <p className="mt-1 text-xs font-semibold text-blue-600">
                                                    <span aria-hidden="true">
                                                        💧{" "}
                                                    </span>
                                                    {Math.round(
                                                        selectedForecast.probabilitePrecipitation,
                                                    )}{" "}
                                                    % de précipitations
                                                </p>
                                            </div>
                                        </div>

                                        <dl className="mt-4 grid grid-cols-4 gap-1.5 text-center">
                                            <MiniInfo
                                                label="Matin"
                                                value={formaterTemperatureOptionnelle(
                                                    selectedForecast
                                                        .temperature.matin,
                                                )}
                                            />

                                            <MiniInfo
                                                label="Jour"
                                                value={formaterTemperatureOptionnelle(
                                                    selectedForecast
                                                        .temperature.jour,
                                                )}
                                            />

                                            <MiniInfo
                                                label="Soir"
                                                value={formaterTemperatureOptionnelle(
                                                    selectedForecast
                                                        .temperature.soir,
                                                )}
                                            />

                                            <MiniInfo
                                                label="Nuit"
                                                value={formaterTemperatureOptionnelle(
                                                    selectedForecast
                                                        .temperature.nuit,
                                                )}
                                            />
                                        </dl>

                                        <dl className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                                            <MiniInfo
                                                label="💨 Vent"
                                                value={formaterValeur(
                                                    selectedForecast.vent
                                                        ?.vitesseKmHeure,
                                                    " km/h",
                                                )}
                                            />

                                            <MiniInfo
                                                label="💧 Humidité"
                                                value={formaterValeur(
                                                    selectedForecast.humidite,
                                                    " %",
                                                )}
                                            />

                                            <MiniInfo
                                                label={
                                                    selectedForecast.neigeMillimetres >
                                                        0
                                                        ? "❄️ Neige"
                                                        : "🌧️ Pluie"
                                                }
                                                value={formaterMillimetres(
                                                    selectedForecast.neigeMillimetres >
                                                        0
                                                        ? selectedForecast.neigeMillimetres
                                                        : selectedForecast.pluieMillimetres,
                                                )}
                                            />
                                        </dl>
                                    </div>
                                )}

                                <p className="mt-3 text-xs leading-5 text-slate-500">
                                    Les prévisions couvrent les 5
                                    prochains jours. Choisissez une
                                    date de visite ou une carte pour voir
                                    le détail : températures, vent,
                                    humidité et précipitations.
                                </p>
                            </>
                        ) : (
                            <p className="mt-4 text-sm leading-6 text-slate-500">
                                {forecastError
                                    ? "Les prévisions sont temporairement indisponibles."
                                    : "Aucune prévision disponible pour ce lieu."}
                            </p>
                        )}
                    </div>

                    <p className="mt-5 border-t border-blue-100 pt-3 text-xs text-slate-400">
                        Source : OpenWeather
                    </p>
                </>
            )}
        </section>
    );
}