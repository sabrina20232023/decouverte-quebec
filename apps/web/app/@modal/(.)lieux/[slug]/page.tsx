
import { notFound } from "next/navigation";

import PlaceDetailsModal from "@/components/places/PlaceDetailsModal";
import { getPlaceBySlug } from "@/lib/places";

export default async function PlaceModalPage({
    params,
}: {
    params: Promise<{
        slug: string;
    }>;
}) {
    const { slug } = await params;

    let place;

    try {
        place = await getPlaceBySlug(slug);
    } catch {
        notFound();
    }

    return <PlaceDetailsModal place={place} />;
}
