import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      // Vinext currently applies this buffering limit to route-handler
      // multipart bodies too. Keep it slightly above the validated 50 MB PDF
      // ceiling so legitimate uploads are not rejected before inspectPdf().
      bodySizeLimit: "52mb",
    },
  },
};

export default nextConfig;
