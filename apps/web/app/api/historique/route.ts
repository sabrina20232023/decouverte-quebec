import { NextRequest } from "next/server";

import { authorized, failure, reply } from "@/lib/api-authorized";

const NON_CONNECTE = { message: "Connexion requise." };

export async function GET() {
    try {
        const result = await authorized<unknown>("/history");

        if (result.status === 401) {
            return reply(NON_CONNECTE, null, 401);
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error, "Erreur d'historique.");
    }
}

export async function POST(request: NextRequest) {
    const body: unknown = await request.json().catch(() => null);

    const placeId =
        body && typeof body === "object"
            ? Number((body as { placeId?: unknown }).placeId)
            : NaN;

    if (!Number.isSafeInteger(placeId) || placeId <= 0) {
        return reply({ message: "Identifiant invalide." }, null, 400);
    }

    try {
        const result = await authorized<unknown>(
            "/history",
            "POST",
            { placeId },
        );

        if (result.status === 401) {
            return reply(NON_CONNECTE, null, 401);
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error, "Erreur d'historique.");
    }
}

export async function DELETE() {
    try {
        const result = await authorized<unknown>("/history", "DELETE");

        if (result.status === 401) {
            return reply(NON_CONNECTE, null, 401);
        }

        return reply(result.data, result.renewedToken);
    } catch (error) {
        return failure(error, "Erreur d'historique.");
    }
}
