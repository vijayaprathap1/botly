import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";

const PRIVATE = ["/app", "/api", "/t/", "/start", "/setup", "/auth", "/demo/"];

/**
 * Search and answer-engine crawlers are named so the intent is explicit and survives any future "*" rule change.
 * Training crawlers (GPTBot, Google-Extended, Applebot-Extended, CCBot) are allowed on purpose: being quoted by
 * AI assistants is the point for a product sold by search. Remove one from this list to opt out.
 */
const AI_AND_SEARCH_BOTS = [
  "Googlebot", "Bingbot", "DuckDuckBot", "Applebot", "Applebot-Extended", "Google-Extended",
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User", "anthropic-ai",
  "PerplexityBot", "Perplexity-User", "CCBot", "Meta-ExternalAgent", "Amazonbot", "YouBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: AI_AND_SEARCH_BOTS, allow: "/", disallow: PRIVATE },
    ],
    sitemap: `${siteUrl()}/sitemap.xml`,
    host: siteUrl(),
  };
}
