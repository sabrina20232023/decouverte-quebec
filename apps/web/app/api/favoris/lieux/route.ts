
import { NextResponse } from "next/server";
import { apiRequest } from "@/lib/auth-server";
import type { Place } from "@/types/place";

export async function GET(request: Request) {
    const origin = new URL(request.url).origin;
    const cookie = request.headers.get("cookie") ?? "";

    const favoritesResponse = await fetch(
        `${origin}/api/favoris`,
        {
            headers: { cookie },
            cache: "no-store",
        },
    );

    if (!favoritesResponse.ok) {
        return NextResponse.json(
            {
                message: "Impossible de charger les favoris.",
            },
            { status: favoritesResponse.status },
        );
    }

    const payload: unknown =
        await favoritesResponse.json();

    const records: unknown[] = Array.isArray(payload)
        ? payload
        : payload && typeof payload === "object"
            ? Array.isArray(
                (payload as Record<string, unknown>).data,
            )
                ? (payload as { data: unknown[] }).data
                : Array.isArray(
                    (payload as Record<string, unknown>).favoris,
                )
                    ? (payload as { favoris: unknown[] }).favoris
                    : []
            : [];

    const ids = [
        ...new Set(
            records
                .map((record) => {
                    if (typeof record === "number") {
                        return record;
                    }

                    if (
                        !record ||
                        typeof record !== "object"
                    ) {
                        return NaN;
                    }

                    const item = record as Record<
                        string,
                        unknown
                    >;

                    const nested =
                        item.place &&
                            typeof item.place === "object"
                            ? (item.place as Record<
                                string,
                                unknown
                            >)
                            : null;

                    return Number(
                        item.placeId ??
                        nested?.id ??
                        item.idLieu,
                    );
                })
                .filter(
                    (id) =>
                        Number.isSafeInteger(id) && id > 0,
                ),
        ),
    ];

    const results = await Promise.allSettled(
        ids.map((id) =>
            apiRequest<Place>(`/places/${id}`),
        ),
    );

    const places = results.flatMap((result) =>
        result.status === "fulfilled"
            ? [result.value]
            : [],
    );

    return NextResponse.json({
        data: places,
        total: ids.length,
        unavailable: ids.length - places.length,
    });
}
