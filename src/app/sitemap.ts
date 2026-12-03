import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://corvoflash.xyz";
  const lastModified = new Date();
  return [
    { url: `${base}/`, lastModified, changeFrequency: "daily", priority: 1.0 },
    { url: `${base}/trade`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/gate`, lastModified, changeFrequency: "daily", priority: 0.9 },
    { url: `${base}/study`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/wallet-rank`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/autopsy`, lastModified, changeFrequency: "weekly", priority: 0.8 },
    { url: `${base}/methodology`, lastModified, changeFrequency: "weekly", priority: 0.7 },
  ];
}
