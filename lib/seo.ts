import { business, SPOKEN_LANGUAGES } from "@/lib/business";
import { config } from "@/lib/config";
import { fmtInr, plans } from "@/lib/plans";

/** Production origin for canonical URLs and structured data. Never "localhost", even in a local build. */
export function siteUrl(): string {
  const u = config.appUrl.replace(/\/$/, "");
  return /localhost|127\.0\.0\.1/.test(u) ? "https://botly.in" : u;
}

export const SITE_NAME = "Botly";
export const TAGLINE = "AI customer support in your customers' language";

/** One-line answer an answer engine can quote. Keep it factual and in sync with lib/plans.ts. */
export function shortAnswer(): string {
  const p = plans();
  return `Botly is an AI customer-support assistant for Indian small businesses and online stores. You add one line of code to your website; it answers visitors in ${SPOKEN_LANGUAGES}, using only the information you approve, says "I don't know" instead of guessing, and sends every lead to your email and WhatsApp. There is a free plan, and paid plans start at ${fmtInr(p.starter.priceInr)} a month.`;
}

/** Serialise JSON-LD for a <script> tag. "<" is escaped so content can never close the tag. */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

export function organizationLd() {
  const url = siteUrl();
  return {
    "@type": "Organization",
    "@id": `${url}/#organization`,
    name: SITE_NAME,
    legalName: business.name,
    url,
    logo: { "@type": "ImageObject", url: `${url}/icon-512.png`, width: 512, height: 512 },
    email: business.email,
    telephone: business.phone,
    areaServed: "IN",
    contactPoint: [{ "@type": "ContactPoint", contactType: "customer support", email: business.email, telephone: business.phone, areaServed: "IN", availableLanguage: ["English", "Tamil", "Hindi"] }],
    // sameAs is deliberately omitted until real social profiles exist. Add LinkedIn, Instagram and X URLs here.
  };
}

export function websiteLd() {
  const url = siteUrl();
  return { "@type": "WebSite", "@id": `${url}/#website`, url, name: SITE_NAME, description: shortAnswer(), inLanguage: "en-IN", publisher: { "@id": `${url}/#organization` } };
}

export function softwareLd() {
  const url = siteUrl();
  const all = plans();
  const offers = (["free", "starter", "growth", "pro"] as const).map((id) => ({
    "@type": "Offer",
    name: all[id].name,
    description: all[id].blurb,
    price: all[id].priceInr,
    priceCurrency: "INR",
    category: id === "free" ? "free" : "subscription",
    availability: "https://schema.org/InStock",
    url: `${url}/#pricing`,
  }));
  return {
    "@type": "SoftwareApplication",
    "@id": `${url}/#software`,
    name: SITE_NAME,
    url,
    applicationCategory: "BusinessApplication",
    applicationSubCategory: "Customer support chatbot",
    operatingSystem: "Web",
    description: shortAnswer(),
    inLanguage: ["en", "ta", "hi"],
    image: `${url}/opengraph-image`,
    featureList: ["Answers only from information you approve", "English, Tamil, Hindi, Hinglish and Tanglish", "Leads sent to email and WhatsApp", "Appointment and callback booking", "One-line install on Shopify, WordPress, Wix and any website", "Unanswered-questions inbox and monthly report"],
    publisher: { "@id": `${url}/#organization` },
    offers,
    // No aggregateRating: do not add one until real, verifiable reviews exist.
  };
}

export function faqLd(items: { q: string; a: string }[]) {
  return { "@type": "FAQPage", mainEntity: items.map((i) => ({ "@type": "Question", name: i.q, acceptedAnswer: { "@type": "Answer", text: i.a } })) };
}

export function breadcrumbLd(trail: { name: string; path: string }[]) {
  const url = siteUrl();
  return { "@type": "BreadcrumbList", itemListElement: trail.map((t, i) => ({ "@type": "ListItem", position: i + 1, name: t.name, item: `${url}${t.path}` })) };
}

export function graph(...nodes: object[]) {
  return { "@context": "https://schema.org", "@graph": nodes };
}

/** Pages in the sitemap, llms.txt and robots. lastModified is only set where the content changed on that date. */
export const PUBLIC_PAGES = [
  { path: "/", priority: 1, changeFrequency: "weekly" as const, lastModified: "2026-11-28", title: "Home", blurb: "What Botly does, how it works, pricing and common questions." },
  { path: "/about", priority: 0.5, changeFrequency: "monthly" as const, lastModified: "2026-11-28", title: "About", blurb: "Who runs Botly and why it exists." },
  { path: "/contact", priority: 0.5, changeFrequency: "monthly" as const, lastModified: "2026-11-28", title: "Contact", blurb: "Email, phone and WhatsApp for support and sales." },
  { path: "/terms", priority: 0.3, changeFrequency: "yearly" as const, title: "Terms of Service", blurb: "The terms for using Botly." },
  { path: "/privacy-policy", priority: 0.3, changeFrequency: "yearly" as const, title: "Privacy Policy", blurb: "How Botly handles personal data." },
  { path: "/refund-policy", priority: 0.3, changeFrequency: "yearly" as const, title: "Refund and Cancellation Policy", blurb: "Refunds and how to cancel." },
  { path: "/shipping-policy", priority: 0.3, changeFrequency: "yearly" as const, title: "Shipping & Delivery Policy", blurb: "Botly is digital; nothing is shipped." },
];
