import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";

import Footer from "@/components/layout/Footer";
import Header from "@/components/layout/Header";

import "./globals.css";

const geistSans = Geist({
    variable: "--font-geist-sans",
    subsets: ["latin"],
});

const geistMono = Geist_Mono({
    variable: "--font-geist-mono",
    subsets: ["latin"],
});

export const metadata: Metadata = {
    title: {
        default: "Découverte Québec",
        template: "%s | Découverte Québec",
    },
    description:
        "Découvrez les lieux, activités et régions à explorer partout au Québec.",
};

interface RootLayoutProps {
    children: React.ReactNode;
    modal: React.ReactNode;
}

export default function RootLayout({
    children,
    modal,
}: Readonly<RootLayoutProps>) {
    return (
        <html
            lang="fr"
            className={`${geistSans.variable} ${geistMono.variable}`}
        >
            <body className="flex min-h-screen flex-col antialiased">
                <Header />

                <main className="flex-1">
                    {children}
                </main>

                <Footer />

                {modal}
            </body>
        </html>
    );
}