
import "server-only";

import { cookies } from "next/headers";

export const API_URL =
    process.env.API_URL ??
    process.env.NEXT_PUBLIC_API_URL ??
    "http://localhost:3001/api";

export const ACCESS_COOKIE = "dq_access";
export const REFRESH_COOKIE = "dq_refresh";

interface TokenResponse {
    accessToken: string;
    refreshToken?: string;
    accessTokenExpiresIn?: string;
    refreshTokenExpiresIn?: string;
}

export interface AuthUser {
    id: number;
    email: string;
    prenom: string;
    nom: string;
    displayName?: string | null;
    avatarUrl?: string | null;
    role?: string;
    estActif?: boolean;
}

export interface LoginResponse extends TokenResponse {
    utilisateur: AuthUser;
    message?: string;
}

export function cookieOptions(maxAge: number) {
    return {
        httpOnly: true as const,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax" as const,
        path: "/",
        maxAge,
    };
}

export async function apiRequest<T>(
    endpoint: string,
    options: RequestInit = {},
): Promise<T> {
    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        cache: "no-store",
        headers: {
            "Content-Type": "application/json",
            ...options.headers,
        },
    });

    const body: unknown = await response.json().catch(
        () => null,
    );

    if (!response.ok) {
        let message = "Une erreur est survenue.";

        if (body && typeof body === "object") {
            const error = body as {
                message?: string | string[];
                error?: string;
            };

            if (Array.isArray(error.message)) {
                message = error.message.join(", ");
            } else if (typeof error.message === "string") {
                message = error.message;
            } else if (typeof error.error === "string") {
                message = error.error;
            }
        }

        throw new Error(message);
    }

    return body as T;
}

export async function getAuthenticatedUser(): Promise<{
    user: AuthUser | null;
    refreshedToken?: string;
}> {
    const cookieStore = await cookies();

    let accessToken = cookieStore.get(ACCESS_COOKIE)?.value;
    const refreshToken = cookieStore.get(REFRESH_COOKIE)?.value;

    if (!accessToken && !refreshToken) {
        return { user: null };
    }

    async function loadProfile(token: string) {
        return apiRequest<AuthUser>("/users/me", {
            headers: {
                Authorization: `Bearer ${token}`,
            },
        });
    }

    if (accessToken) {
        try {
            return {
                user: await loadProfile(accessToken),
            };
        } catch {
            // On tente le renouvellement ci-dessous.
        }
    }

    if (!refreshToken) {
        return { user: null };
    }

    try {
        const renewed = await apiRequest<TokenResponse>(
            "/auth/refresh",
            {
                method: "POST",
                body: JSON.stringify({ refreshToken }),
            },
        );

        accessToken = renewed.accessToken;

        return {
            user: await loadProfile(accessToken),
            refreshedToken: accessToken,
        };
    } catch {
        return { user: null };
    }
}
