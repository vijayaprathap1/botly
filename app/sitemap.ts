import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, siteUrl } from "@/lib/seo";

/** Public marketing and legal pages only (the dashboard and test links are private). */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = siteUrl();
  return PUBLIC_PAGES.map((p) => ({
    url: `${base}${p.path === "/" ? "" : p.path}`,
    changeFrequency: p.changeFrequency,
    priority: p.priority,
    ...("lastModified" in p && p.lastModified ? { lastModified: new Date(p.lastModified) } : {}),
  }));
}
