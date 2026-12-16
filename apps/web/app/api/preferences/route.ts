import { NextRequest } from "next/server";

import { authorized, failure, reply } from "@/lib/api-authorized";

const NON_CONNECTE = { message: "Connexion requise." };

export async function GET() {
    try {
        const result = await authorized<unknown>(
            "/users/me/preferences",
        );

        if (result.status === 401) {
            return reply(NON_CONNECTE, null, 401);
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error, "Erreur de préférences.");
    }
}

export async function PUT(request: NextRequest) {
    const body: unknown = await request.json().catch(() => null);

    const provinceCode =
        body && typeof body === "object"
            ? (body as { provinceCode?: unknown }).provinceCode
            : undefined;

    if (
        provinceCode !== undefined &&
        provinceCode !== null &&
        typeof provinceCode !== "string"
    ) {
        return reply({ message: "Province invalide." }, null, 400);
    }

    try {
        const result = await authorized<unknown>(
            "/users/me/preferences",
            "PUT",
            { provinceCode: provinceCode ?? null },
        );

        if (result.status === 401) {
            return reply(NON_CONNECTE, null, 401);
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error, "Erreur de préférences.");
    }
}
