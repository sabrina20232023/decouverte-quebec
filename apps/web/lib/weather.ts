
import { apiFetch } from "./api";
import type {
    CurrentWeather,
    CompleteWeather,
    DailyWeatherForecast,
} from "@/types/weather";

interface WeatherCoordinates {
    latitude: number;
    longitude: number;
    placeId?: number;
}

function weatherQuery({
    latitude,
    longitude,
    placeId,
}: WeatherCoordinates): string {
    const params = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
    });

    if (placeId !== undefined) {
        params.set("placeId", String(placeId));
    }

    return params.toString();
}

export async function getCurrentWeather(
    latitude: number,
    longitude: number,
): Promise<CurrentWeather> {
    return apiFetch<CurrentWeather>(
        `/weather/current?${weatherQuery({
            latitude,
            longitude,
        })}`,
    );
}

export async function getWeatherForecast(
    coordinates: WeatherCoordinates,
): Promise<DailyWeatherForecast[]> {
    return apiFetch<DailyWeatherForecast[]>(
        `/weather/forecast?${weatherQuery(coordinates)}`,
    );
}

export async function getWeatherComplete(
    coordinates: WeatherCoordinates,
): Promise<CompleteWeather> {
    return apiFetch<CompleteWeather>(
        `/weather/complete?${weatherQuery(coordinates)}`,
    );
}
