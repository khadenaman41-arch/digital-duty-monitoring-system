import type { NextConfig } from "next";

const configuredBackend = process.env.BACKEND_INTERNAL_URL?.replace(/\/+$/, "");
const backendUrl = configuredBackend || "http://127.0.0.1:8000";

const explicitWsUrl = process.env.NEXT_PUBLIC_WS_BASE_URL?.replace(/\/+$/, "");
const derivedWsUrl =
  explicitWsUrl ||
  (configuredBackend
    ? configuredBackend.replace(/^https:\/\//i, "wss://").replace(/^http:\/\//i, "ws://")
    : undefined);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  ...(derivedWsUrl ? { env: { NEXT_PUBLIC_WS_BASE_URL: derivedWsUrl } } : {}),
  async rewrites() {
    return [
      {
        source: "/api/v1/:path*",
        destination: `${backendUrl}/api/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
