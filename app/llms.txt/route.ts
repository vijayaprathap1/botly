import { business } from "@/lib/business";
import { fmtInr, plans } from "@/lib/plans";
import { PUBLIC_PAGES, shortAnswer, siteUrl } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 3600;

/** /llms.txt: a short, plain-markdown map of the site for AI assistants (llmstxt.org). */
export function GET() {
  const url = siteUrl();
  const p = plans();
  const body = `# Botly

> ${shortAnswer()}

## Key facts
- Who it is for: Indian small businesses, clinics, salons and online stores (Shopify, WordPress, Wix or any website).
- Install: one script tag. No other setup.
- Languages: English, Tamil, Hindi, plus mixed messages (Hinglish, Tanglish).
- Honesty: answers only from information the business has approved; otherwise it says it doesn't know and offers a person.
- Leads: name and phone are collected in chat and sent to the owner by email and WhatsApp.
- Pricing (INR per month): Free ${fmtInr(0)}, Starter ${fmtInr(p.starter.priceInr)}, Growth ${fmtInr(p.growth.priceInr)}, Pro ${fmtInr(p.pro.priceInr)}.
- Contact: ${business.email}, ${business.phone}

## Pages
${PUBLIC_PAGES.map((x) => `- [${x.title}](${url}${x.path === "/" ? "" : x.path}): ${x.blurb}`).join("\n")}

## Optional
- [Full text for AI assistants](${url}/llms-full.txt)
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
