
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import {
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    apiRequest,
    cookieOptions,
} from "@/lib/auth-server";

async function authorized<T>(
    endpoint: string,
    method = "GET",
    body?: unknown,
) {
    const jar = await cookies();

    let token = jar.get(ACCESS_COOKIE)?.value;
    const refresh = jar.get(REFRESH_COOKIE)?.value;

    if (!token && !refresh) {
        return {
            status: 401 as const,
            data: null as T | null,
            renewedToken: null as string | null,
        };
    }

    async function call(accessToken: string) {
        return apiRequest<T>(endpoint, {
            method,
            headers: {
                Authorization: `Bearer ${accessToken}`,
            },
            ...(body === undefined
                ? {}
                : { body: JSON.stringify(body) }),
        });
    }

    try {
        if (token) {
            return {
                status: 200 as const,
                data: await call(token),
                renewedToken: null,
            };
        }
    } catch {
        // Le token peut avoir expire.
    }

    if (!refresh) {
        return {
            status: 401 as const,
            data: null,
            renewedToken: null,
        };
    }

    const session = await apiRequest<{
        accessToken: string;
    }>("/auth/refresh", {
        method: "POST",
        body: JSON.stringify({
            refreshToken: refresh,
        }),
    });

    token = session.accessToken;

    return {
        status: 200 as const,
        data: await call(token),
        renewedToken: token,
    };
}

function reply(
    data: unknown,
    token: string | null,
    status = 200,
) {
    const response = NextResponse.json(data, { status });

    if (token) {
        response.cookies.set(
            ACCESS_COOKIE,
            token,
            cookieOptions(15 * 60),
        );
    }

    return response;
}

function failure(error: unknown) {
    return NextResponse.json(
        {
            message:
                error instanceof Error
                    ? error.message
                    : "Erreur de favoris.",
        },
        { status: 502 },
    );
}

export async function GET(request: NextRequest) {
    const placeId = request.nextUrl.searchParams.get("placeId");

    if (
        placeId &&
        (!Number.isSafeInteger(Number(placeId)) ||
            Number(placeId) <= 0)
    ) {
        return reply(
            { message: "Identifiant invalide." },
            null,
            400,
        );
    }

    try {
        const endpoint = placeId
            ? `/favorites/exists?placeId=${placeId}`
            : "/favorites";

        const result = await authorized<unknown>(endpoint);

        if (result.status === 401) {
            return reply(
                { message: "Connexion requise." },
                null,
                401,
            );
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error);
    }
}

export async function POST(request: NextRequest) {
    const body = await request.json().catch(() => null);
    const placeId = body?.placeId;

    if (
        !Number.isSafeInteger(placeId) ||
        placeId <= 0
    ) {
        return reply(
            { message: "Identifiant invalide." },
            null,
            400,
        );
    }

    try {
        const result = await authorized<unknown>(
            "/favorites",
            "POST",
            { placeId },
        );

        if (result.status === 401) {
            return reply(
                { message: "Connexion requise." },
                null,
                401,
            );
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error);
    }
}

export async function DELETE(request: NextRequest) {
    const placeId = Number(
        request.nextUrl.searchParams.get("placeId"),
    );

    if (
        !Number.isSafeInteger(placeId) ||
        placeId <= 0
    ) {
        return reply(
            { message: "Identifiant invalide." },
            null,
            400,
        );
    }

    try {
        const result = await authorized<unknown>(
            `/favorites/${placeId}`,
            "DELETE",
        );

        if (result.status === 401) {
            return reply(
                { message: "Connexion requise." },
                null,
                401,
            );
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error);
    }
}
