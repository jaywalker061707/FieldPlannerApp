import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "BeeLine Field Planner",
    short_name: "Field Planner",
    start_url: "/",
    display: "standalone",
    background_color: "#f5f0ff",
    theme_color: "#1a0f2e",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
