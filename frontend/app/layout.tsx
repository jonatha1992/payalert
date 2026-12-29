import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { connection } from "next/server";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import AppVersion from "@/components/AppVersion";
import MadeBy from "@/components/MadeBy";
import { Toaster } from "sonner";
import { QueryProvider } from "@/components/QueryProvider";
import { webSsoEnabled } from "@/lib/server/webSsoHttp";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#ffffff",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export const metadata: Metadata = {
  title: "PayAlert",
  description: "Admin Dashboard for PayAlert",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "PayAlert",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // El flag llega al contenedor en ejecución, no durante el build.
  await connection();
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased min-h-screen flex flex-col`}>
        <QueryProvider>
          <AuthProvider webSso={webSsoEnabled()}>
            <main className="flex-1">{children}</main>
            <footer className="flex w-full flex-wrap items-center justify-center gap-x-4 px-3 py-2">
              <AppVersion />
              <MadeBy />
            </footer>
            <Toaster richColors position="top-right" />
          </AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
