import ModalCloseButton from "@/components/places/ModalCloseButton";
import FavoriteButton from "@/components/places/FavoriteButton";
import PlaceImage from "@/components/places/PlaceImage";
import PlaceWeather from "@/components/places/PlaceWeather";
import TrackView from "@/components/places/TrackView";

import type { Place } from "@/types/place";

interface PlaceDetailsModalProps {
    place: Place;
}

/** Lien officiel de la licence, quand elle est reconnue. */
function urlLicence(licence: string | null): string | null {
    if (!licence) {
        return null;
    }

    const l = licence.trim().toLowerCase().replace(/\s+/g, " ");
    const cc = l.match(/^cc[ -]by(?:[ -](sa))?[ -](\d\.\d)/);

    if (cc) {
        return `https://creativecommons.org/licenses/by${cc[1] ? "-sa" : ""}/${cc[2]}/`;
    }

    if (/^cc0/.test(l)) {
        return "https://creativecommons.org/publicdomain/zero/1.0/";
    }

    return null;
}

const CREDIT_TEXTE =
    /^([\s\S]*?)\n\n(Source : Wikipédia|Adapté de Wikipédia|Traduit de Wikipédia en anglais) \(CC BY-SA 4\.0\) — (https?:\/\/\S+)\s*$/;

/** Sépare le texte du crédit que l'enrichissement ajoute à la fin de la description. */
function separerCredit(description: string): {
    texte: string;
    mention: string | null;
    lien: string | null;
} {
    const trouve = description.match(CREDIT_TEXTE);

    return trouve
        ? { texte: trouve[1].trim(), mention: trouve[2], lien: trouve[3] }
        : { texte: description, mention: null, lien: null };
}

export default function PlaceDetailsModal({
    place,
}: PlaceDetailsModalProps) {
    const imagePrincipale =
        place.images?.find(
            (image) => image.estImagePrincipale,
        )?.url ??
        place.thumbnailUrl ??
        place.images?.[0]?.url ??
        null;

    // Crédit de la photo affichée (obligatoire pour les licences CC BY / CC BY-SA).
    const imageAffichee =
        place.images?.find((image) => image.url === imagePrincipale) ??
        null;

    const creditAuteur = imageAffichee?.auteur?.trim() || null;
    const creditLicence = imageAffichee?.licence?.trim() || null;
    const creditLien = imageAffichee?.sourceUrl?.trim() || null;
    const aUnCredit = Boolean(creditAuteur || creditLicence);

    const activites =
        place.placeActivities
            ?.map((item) => item.activity)
            .filter(Boolean) ?? [];

    const siteOfficiel =
        place.links?.find(
            (link) => link.type === "OFFICIAL",
        )?.url ??
        place.siteWeb ??
        null;

    const adresseComplete = [
        place.adresse,
        place.ville,
        place.codePostal,
    ]
        .filter(Boolean)
        .join(", ");

    const googleMapsUrl =
        "https://www.google.com/maps/search/?api=1&query=" +
        encodeURIComponent(
            `${place.latitude},${place.longitude}`,
        );

    const aContact = Boolean(
        siteOfficiel || place.telephone || place.email,
    );

    const aDesInfosPratiques = Boolean(
        place.horaire ||
        place.tempsVisite ||
        place.prix ||
        place.stationnement ||
        place.accessibilite,
    );

    // La ville peut être absente en base (lieux importés).
    const ville = place.ville?.trim() || null;

    const description =
        place.description ||
        place.resume ||
        `${place.nom} est un lieu de la catégorie « ${place.category.nom} » situé ${ville
            ? `à ${ville} (${place.region.nom}, ${place.region.province.nom})`
            : `dans la région ${place.region.nom} (${place.region.province.nom})`
        }. Les informations détaillées seront ajoutées prochainement.`;

    const { texte: texteDescription, mention, lien: lienArticle } =
        separerCredit(description);

    const lienLicenceImage = urlLicence(creditLicence);

    const localisationEntete = [
        ville,
        place.region.nom,
        place.region.province.nom,
    ]
        .filter(Boolean)
        .join(" · ");

    return (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/65 p-3 backdrop-blur-sm sm:p-6">
            <div className="flex min-h-full items-center justify-center">
                <article className="relative my-4 w-full max-w-6xl overflow-hidden rounded-[2rem] bg-white shadow-2xl">
                    <TrackView place={place} />

                    {/* IMAGE PRINCIPALE */}
                    <section className="relative min-h-[280px] overflow-hidden bg-slate-900 sm:min-h-[380px]">
                        <PlaceImage
                            src={imagePrincipale}
                            alt={place.nom}
                            categorySlug={place.category.slug}
                            categoryName={place.category.nom}
                            variante="hero"
                            className="absolute inset-0 h-full w-full object-cover"
                        />

                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-black/10" />

                        <ModalCloseButton />

                        {aUnCredit && (
                            <p className="absolute left-4 top-4 z-10 max-w-[70%] rounded-full bg-black/50 px-3 py-1.5 text-[11px] leading-4 text-white/90 backdrop-blur">
                                Photo :{" "}
                                {creditAuteur}
                                {creditAuteur && creditLicence && " · "}
                                {creditLicence &&
                                    (lienLicenceImage ? (
                                        <a
                                            href={lienLicenceImage}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="underline"
                                        >
                                            {creditLicence}
                                        </a>
                                    ) : (
                                        creditLicence
                                    ))}
                                {creditLien && (
                                    <>
                                        {" · "}
                                        <a
                                            href={creditLien}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="underline"
                                        >
                                            Wikimedia Commons
                                        </a>
                                    </>
                                )}
                            </p>
                        )}

                        <div className="absolute inset-x-0 bottom-0 z-10 p-6 text-white sm:p-10">
                            <p className="text-xs font-bold uppercase tracking-[0.2em] text-blue-200">
                                {place.category.nom}
                            </p>

                            <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-5xl">
                                {place.nom}
                            </h2>

                            <p className="mt-3 text-sm text-white/85 sm:text-base">
                                {localisationEntete}
                            </p>
                        </div>
                    </section>

                    {/* CONTENU PRINCIPAL */}
                    <div className="grid gap-10 p-6 sm:p-10 lg:grid-cols-[minmax(0,1fr)_340px]">

                        {/* COLONNE GAUCHE */}
                        <div className="min-w-0">

                            {/* BADGES */}
                            <div className="flex flex-wrap gap-2">
                                {place.estVedette && (
                                    <span className="rounded-full bg-amber-50 px-4 py-2 text-xs font-bold text-amber-700">
                                        À découvrir
                                    </span>
                                )}

                                {place.estGratuit && (
                                    <span className="rounded-full bg-emerald-50 px-4 py-2 text-xs font-bold text-emerald-700">
                                        Accès gratuit
                                    </span>
                                )}

                                {place.note !== null && (
                                    <span className="rounded-full bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700">
                                        ★ {place.note}
                                        {place.nombreAvis > 0 &&
                                            ` · ${place.nombreAvis.toLocaleString(
                                                "fr-CA",
                                            )} avis`}
                                    </span>
                                )}
                            </div>

                            {/* DESCRIPTION */}
                            <section className="mt-8">
                                <h3 className="text-2xl font-bold text-slate-950">
                                    À propos
                                </h3>

                                <p className="mt-4 max-w-3xl whitespace-pre-line text-base leading-8 text-slate-600">
                                    {texteDescription}
                                </p>

                                {mention && lienArticle && (
                                    <p className="mt-3 max-w-3xl text-xs leading-5 text-slate-500">
                                        {mention}{" "}
                                        <a
                                            href={lienArticle}
                                            target="_blank"
                                            rel="noreferrer"
                                            className="underline hover:text-slate-700"
                                        >
                                            (voir l&apos;article)
                                        </a>
                                        {" · "}
                                        <a
                                            href="https://creativecommons.org/licenses/by-sa/4.0/deed.fr"
                                            target="_blank"
                                            rel="noreferrer"
                                            className="underline hover:text-slate-700"
                                        >
                                            CC BY-SA 4.0
                                        </a>
                                    </p>
                                )}
                            </section>

                            {/* ACTIVITÉS */}
                            {activites.length > 0 && (
                                <section className="mt-9">
                                    <h3 className="text-xl font-bold text-slate-950">
                                        Activités
                                    </h3>

                                    <div className="mt-4 flex flex-wrap gap-2">
                                        {activites.map((activite) => (
                                            <span
                                                key={activite.id}
                                                className="rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-700"
                                            >
                                                {activite.nom}
                                            </span>
                                        ))}
                                    </div>
                                </section>
                            )}

                            {/* INFORMATIONS PRATIQUES */}
                            {aDesInfosPratiques && (
                                <section className="mt-10">
                                    <h3 className="text-xl font-bold text-slate-950">
                                        Informations pratiques
                                    </h3>

                                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                                        {place.horaire && (
                                            <InfoCard
                                                label="Horaire"
                                                value={place.horaire}
                                            />
                                        )}

                                        {place.tempsVisite && (
                                            <InfoCard
                                                label="Durée conseillée"
                                                value={place.tempsVisite}
                                            />
                                        )}

                                        {place.prix && (
                                            <InfoCard
                                                label="Tarification"
                                                value={place.prix}
                                            />
                                        )}

                                        {place.stationnement && (
                                            <InfoCard
                                                label="Stationnement"
                                                value={place.stationnement}
                                            />
                                        )}
                                    </div>

                                    {place.accessibilite && (
                                        <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50 p-5">
                                            <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">
                                                Accessibilité
                                            </p>

                                            <p className="mt-2 text-sm leading-6 text-slate-700">
                                                {place.accessibilite}
                                            </p>
                                        </div>
                                    )}
                                </section>
                            )}

                            {/* LOCALISATION, CONTACT ET FAVORIS */}
                            <div className="mt-10 grid gap-4 sm:grid-cols-2">
                                {/* LOCALISATION */}
                                <section
                                    className={`rounded-[1.5rem] border border-slate-200 bg-slate-50 p-6 ${aContact ? "" : "sm:col-span-2"
                                        }`}
                                >
                                    <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">
                                        Localisation
                                    </p>

                                    <h3 className="mt-4 text-lg font-bold text-slate-950">
                                        {place.nom}
                                    </h3>

                                    {adresseComplete && (
                                        <p className="mt-3 text-sm leading-6 text-slate-600">
                                            {adresseComplete}
                                        </p>
                                    )}

                                    <p className="mt-1 text-sm leading-6 text-slate-500">
                                        {place.region.nom},{" "}
                                        {place.region.province.nom}
                                    </p>

                                    <a
                                        href={googleMapsUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="mt-5 flex min-h-12 items-center justify-center rounded-xl bg-slate-950 px-4 text-sm font-bold text-white transition hover:bg-blue-700"
                                    >
                                        Voir sur la carte
                                    </a>
                                </section>

                                {/* CONTACT */}
                                {aContact && (
                                    <section className="rounded-[1.5rem] border border-slate-200 bg-white p-6">
                                        <p className="text-xs font-bold uppercase tracking-[0.15em] text-slate-400">
                                            Contact
                                        </p>

                                        <div className="mt-4 space-y-3 text-sm">
                                            {siteOfficiel && (
                                                <a
                                                    href={siteOfficiel}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    className="block font-bold text-blue-600 hover:text-blue-800"
                                                >
                                                    Visiter le site officiel →
                                                </a>
                                            )}

                                            {place.telephone && (
                                                <a
                                                    href={`tel:${place.telephone}`}
                                                    className="block text-slate-600 hover:text-blue-600"
                                                >
                                                    {place.telephone}
                                                </a>
                                            )}

                                            {place.email && (
                                                <a
                                                    href={`mailto:${place.email}`}
                                                    className="block break-all text-slate-600 hover:text-blue-600"
                                                >
                                                    {place.email}
                                                </a>
                                            )}
                                        </div>
                                    </section>
                                )}

                            </div>

                            <div className="mt-4">
                                <FavoriteButton placeId={place.id} />
                            </div>
                        </div>

                        {/* COLONNE DROITE */}
                        <aside className="min-w-0 space-y-4">

                            {/* MÉTÉO ACTUELLE ET PRÉVISIONS */}
                            <PlaceWeather
                                latitude={place.latitude}
                                longitude={place.longitude}
                            />

                        </aside>
                    </div>
                </article>
            </div>
        </div>
    );
}

function InfoCard({
    label,
    value,
}: {
    label: string;
    value: string;
}) {
    return (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">
                {label}
            </p>

            <p className="mt-2 text-sm font-semibold leading-6 text-slate-700">
                {value}
            </p>
        </div>
    );
}