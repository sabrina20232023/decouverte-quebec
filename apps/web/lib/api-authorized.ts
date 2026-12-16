import "server-only";

import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import {
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    apiRequest,
    cookieOptions,
} from "@/lib/auth-server";

/**
 * Appel authentifié de l'API depuis une route du site :
 * utilise le jeton d'accès, et le renouvelle avec le jeton
 * de rafraîchissement si nécessaire.
 */
export async function authorized<T>(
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
        // Le jeton peut avoir expiré : on tente le renouvellement.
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

export function reply(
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

export function failure(error: unknown, defaut: string) {
    return NextResponse.json(
        {
            message:
                error instanceof Error ? error.message : defaut,
        },
        { status: 502 },
    );
}
