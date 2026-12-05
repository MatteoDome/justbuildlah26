import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  serverExternalPackages: ["playwright", "@google/genai", "ws"],
};

export default nextConfig;
