/** Affiché pendant le chargement d'une page (utile quand le serveur se réveille). */
export default function Chargement() {
    return (
        <main
            className="flex-1 bg-slate-50 py-16"
            aria-busy="true"
            aria-live="polite"
        >
            <div className="mx-auto w-[90%]">
                <div className="h-4 w-32 animate-pulse rounded-full bg-slate-200" />
                <div className="mt-4 h-10 w-80 max-w-full animate-pulse rounded-xl bg-slate-200" />

                <div className="mt-12 grid gap-7 md:grid-cols-2 xl:grid-cols-3">
                    {Array.from({ length: 6 }).map((_, index) => (
                        <div
                            key={index}
                            className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm"
                        >
                            <div className="h-64 animate-pulse bg-slate-200" />

                            <div className="space-y-3 p-6">
                                <div className="h-3 w-24 animate-pulse rounded-full bg-slate-200" />
                                <div className="h-6 w-3/4 animate-pulse rounded-lg bg-slate-200" />
                                <div className="h-4 w-1/2 animate-pulse rounded-full bg-slate-200" />
                            </div>
                        </div>
                    ))}
                </div>

                <p className="mt-10 text-center text-sm font-medium text-slate-500">
                    Chargement en cours… le premier affichage peut
                    prendre un instant.
                </p>
            </div>
        </main>
    );
}
