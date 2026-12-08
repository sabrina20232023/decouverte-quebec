
import { NextRequest, NextResponse } from "next/server";

import {
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    apiRequest,
    cookieOptions,
    getAuthenticatedUser,
    type AuthUser,
    type LoginResponse,
} from "@/lib/auth-server";

interface Context {
    params: Promise<{ action: string }>;
}

function errorResponse(error: unknown) {
    return NextResponse.json(
        {
            message:
                error instanceof Error
                    ? error.message
                    : "Une erreur est survenue.",
        },
        { status: 400 },
    );
}

function saveSession(
    response: NextResponse,
    session: LoginResponse,
) {
    response.cookies.set(
        ACCESS_COOKIE,
        session.accessToken,
        cookieOptions(15 * 60),
    );

    response.cookies.set(
        REFRESH_COOKIE,
        session.refreshToken ?? "",
        cookieOptions(7 * 24 * 60 * 60),
    );
}

function clearSession(response: NextResponse) {
    response.cookies.delete(ACCESS_COOKIE);
    response.cookies.delete(REFRESH_COOKIE);
}

export async function GET(
    _request: NextRequest,
    context: Context,
) {
    const { action } = await context.params;

    if (action !== "me") {
        return NextResponse.json(
            { message: "Route introuvable." },
            { status: 404 },
        );
    }

    const session = await getAuthenticatedUser();

    if (!session.user) {
        const response = NextResponse.json(
            { utilisateur: null },
            { status: 401 },
        );

        clearSession(response);
        return response;
    }

    const response = NextResponse.json({
        utilisateur: session.user,
    });

    if (session.refreshedToken) {
        response.cookies.set(
            ACCESS_COOKIE,
            session.refreshedToken,
            cookieOptions(15 * 60),
        );
    }

    return response;
}

export async function POST(
    request: NextRequest,
    context: Context,
) {
    const { action } = await context.params;

    if (action === "logout") {
        const refreshToken =
            request.cookies.get(REFRESH_COOKIE)?.value;

        let revoked = true;

        if (refreshToken) {
            try {
                await apiRequest("/auth/logout", {
                    method: "POST",
                    body: JSON.stringify({ refreshToken }),
                });
            } catch {
                revoked = false;
            }
        }

        const response = NextResponse.json({
            message: revoked
                ? "Déconnexion réussie."
                : "Session locale fermée. La révocation du jeton distant n'a pas pu être confirmée.",
        });

        clearSession(response);
        return response;
    }

    if (action !== "login" && action !== "register") {
        return NextResponse.json(
            { message: "Route introuvable." },
            { status: 404 },
        );
    }

    try {
        const body: unknown = await request.json();

        if (!body || typeof body !== "object") {
            return NextResponse.json(
                { message: "Données invalides." },
                { status: 400 },
            );
        }

        if (action === "register") {
            const result = await apiRequest<unknown>(
                "/auth/register",
                {
                    method: "POST",
                    body: JSON.stringify(body),
                },
            );

            return NextResponse.json(result, { status: 201 });
        }

        const session = await apiRequest<LoginResponse>(
            "/auth/login",
            {
                method: "POST",
                body: JSON.stringify(body),
            },
        );

        if (!session.accessToken || !session.refreshToken) {
            throw new Error(
                "La réponse de connexion ne contient pas les jetons attendus.",
            );
        }

        const response = NextResponse.json({
            utilisateur: session.utilisateur,
            message: session.message,
        });

        saveSession(response, session);
        return response;
    } catch (error) {
        return errorResponse(error);
    }
}

export async function PATCH(
    request: NextRequest,
    context: Context,
) {
    const { action } = await context.params;

    if (action !== "me") {
        return NextResponse.json(
            { message: "Route introuvable." },
            { status: 404 },
        );
    }

    const session = await getAuthenticatedUser();

    if (!session.user) {
        return NextResponse.json(
            { message: "Veuillez vous connecter." },
            { status: 401 },
        );
    }

    const accessToken =
        session.refreshedToken ??
        request.cookies.get(ACCESS_COOKIE)?.value;

    if (!accessToken) {
        return NextResponse.json(
            { message: "Session expirée." },
            { status: 401 },
        );
    }

    try {
        const body: unknown = await request.json();

        const utilisateur = await apiRequest<AuthUser>(
            "/users/me",
            {
                method: "PATCH",
                headers: {
                    Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify(body),
            },
        );

        const response = NextResponse.json({ utilisateur });

        if (session.refreshedToken) {
            response.cookies.set(
                ACCESS_COOKIE,
                session.refreshedToken,
                cookieOptions(15 * 60),
            );
        }

        return response;
    } catch (error) {
        return errorResponse(error);
    }
}
