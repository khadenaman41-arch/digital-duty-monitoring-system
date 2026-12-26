import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { AppPreferencesProvider } from "@/components/providers/app-preferences";
import { PwaRegister } from "@/components/pwa/pwa-register";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Digital Duty Monitoring System",
  description: "One Platform. Every Department. Complete Control.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "DDMS",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/icon-192.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0f2544",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('nexora_theme');if(t==='dark'){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark';}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen font-sans antialiased">
        <PwaRegister />
        <AppPreferencesProvider>
          <ToastProvider>{children}</ToastProvider>
        </AppPreferencesProvider>
      </body>
    </html>
  );
}
