import { homeFaqs } from "@/components/home/faq";
import { business } from "@/lib/business";
import { fmtInr, paidPlans, plans } from "@/lib/plans";
import { shortAnswer, siteUrl } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 3600;

/** /llms-full.txt: the homepage facts in one plain-text file, generated from the same sources as the page. */
export function GET() {
  const url = siteUrl();
  const free = plans().free;
  const planText = [free, ...paidPlans()]
    .map((x) => `### ${x.name}: ${x.priceInr === 0 ? "free" : `${fmtInr(x.priceInr)} per month`}\n${x.blurb}.\n${x.features.map((f) => `- ${f}`).join("\n")}`)
    .join("\n\n");
  const faq = homeFaqs().map((f) => `### ${f.q}\n${f.a}`).join("\n\n");
  const body = `# Botly (${url})

${shortAnswer()}

## Plans
${planText}

## Frequently asked questions
${faq}

## Contact
${business.email} · ${business.phone}
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
