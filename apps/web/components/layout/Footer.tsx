import Link from "next/link";

export default function Footer() {
    return (
        <footer className="border-t border-slate-200 bg-slate-950 text-slate-300">
            <div className="mx-auto grid max-w-7xl gap-8 px-6 py-10 md:grid-cols-2 lg:px-8">
                <div>
                    <p className="text-lg font-bold text-white">
                        Découverte Canada
                    </p>

                    <p className="mt-3 max-w-md text-sm leading-6 text-slate-400">
                        Découvrez des lieux, des activités et des régions à
                        explorer partout au Canada.
                    </p>
                </div>

                <div className="flex gap-6 md:justify-end">
                    <Link
                        href="/"
                        className="text-sm transition hover:text-white"
                    >
                        Accueil
                    </Link>

                    <Link
                        href="/lieux"
                        className="text-sm transition hover:text-white"
                    >
                        Explorer
                    </Link>

                    <Link
                        href="/favoris"
                        className="text-sm transition hover:text-white"
                    >
                        Favoris
                    </Link>
                </div>
            </div>

            <div className="border-t border-slate-800 px-6 py-5 text-center text-sm text-slate-500">
                <p>© 2026 Découverte Canada</p>

                <p className="mt-1 text-xs">
                    Données des lieux :{" "}
                    <a
                        href="https://www.openstreetmap.org/copyright"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 transition hover:text-slate-300"
                    >
                        © contributeurs OpenStreetMap
                    </a>
                    , via{" "}
                    <a
                        href="https://www.geoapify.com/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 transition hover:text-slate-300"
                    >
                        Geoapify
                    </a>
                    .
                </p>
            </div>
        </footer>
    );
}