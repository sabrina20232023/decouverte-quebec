import Link from "next/link";

import { getImagePrincipale } from "@/lib/placeImages";
import FavoriteButton from "@/components/places/FavoriteButton";
import PlaceImage from "@/components/places/PlaceImage";
import type { Place } from "@/types/place";

/** Carte d'un lieu touristique. */
export default function PlaceCard({
    place,
}: {
    place: Place;
}) {
    const image = getImagePrincipale(place);

    return (
        <div className="relative">
            <Link
                href={`/lieux/${place.slug}`}
                className="group block overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm transition duration-300 hover:-translate-y-1 hover:shadow-xl"
            >
                <div className="relative h-64 overflow-hidden bg-slate-100">
                    <PlaceImage
                        src={image?.url}
                        alt={image?.alt ?? place.nom}
                        categorySlug={place.category?.slug}
                        categoryName={place.category?.nom}
                        loading="lazy"
                        className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                    />

                    <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/40 to-transparent" />

                    <span className="absolute bottom-4 left-4 rounded-full bg-white/95 px-3 py-1.5 text-xs font-bold text-slate-800 shadow-sm">
                        {place.region?.nom}
                    </span>

                    {place.estGratuit && (
                        <span className="absolute right-4 top-4 rounded-full bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm">
                            Gratuit
                        </span>
                    )}
                </div>

                <div className="p-6">
                    <p className="text-xs font-bold uppercase tracking-wider text-blue-600">
                        {place.category?.nom}
                    </p>

                    <h3 className="mt-2 text-xl font-bold text-slate-950 transition group-hover:text-blue-700">
                        {place.nom}
                    </h3>

                    <p className="mt-2 text-sm font-medium text-slate-500">
                        {place.ville}
                    </p>

                    {place.resume && (
                        <p className="mt-4 line-clamp-2 text-sm leading-6 text-slate-600">
                            {place.resume}
                        </p>
                    )}

                    <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-5">
                        <span className="text-sm font-bold text-blue-600">
                            Voir le lieu
                        </span>

                        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 font-bold text-blue-600 transition group-hover:translate-x-1 group-hover:bg-blue-600 group-hover:text-white">
                            →
                        </span>
                    </div>
                </div>
            </Link>

            <div className="absolute right-4 bottom-4 z-10">
                <FavoriteButton
                    placeId={place.id}
                    compact
                />
            </div>
        </div>
    );
}