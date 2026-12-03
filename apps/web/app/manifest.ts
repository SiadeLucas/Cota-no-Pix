import type { MetadataRoute } from "next";

/** Lets the phone install Cota no Pix as an app (home screen icon, no browser bar). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cota no Pix",
    short_name: "Cota no Pix",
    description: "Seu dólar, com seu Pix. Invista em dólar em menos de 1 minuto.",
    lang: "pt-BR",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F7F4EF",
    theme_color: "#F7F4EF",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
