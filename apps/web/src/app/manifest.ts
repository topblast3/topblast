import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Topblast",
    short_name: "Topblast",
    description:
      "Launch and trade fixed-supply community tokens on Robinhood Chain with automatic liquidity graduation.",
    start_url: "/explore",
    display: "standalone",
    background_color: "#050505",
    theme_color: "#050505",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
