import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Trip expenses",
    short_name: "Trip expenses",
    start_url: "/",
    display: "standalone",
    background_color: "#f1f4f6",
    theme_color: "#0b7a6f",
    // Android: "Share" on a receipt photo can send it straight into a new expense
    share_target: { action: "/share-target", method: "POST", enctype: "multipart/form-data", params: { files: [{ name: "receipt", accept: ["image/*"] }] } },
    shortcuts: [
      { name: "Add expense", short_name: "Add", description: "Log an expense in your last trip", url: "/?go=add", icons: [{ src: "/apple-icon.png", sizes: "180x180", type: "image/png" }] },
      { name: "Settle up", short_name: "Settle up", description: "See who owes what in your last trip", url: "/?go=settle", icons: [{ src: "/apple-icon.png", sizes: "180x180", type: "image/png" }] },
    ],
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
