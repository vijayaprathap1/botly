import type { Metadata, Viewport } from "next";
import { SPOKEN_LANGUAGES } from "@/lib/business";
import { plans } from "@/lib/plans";
import { faqLd, graph, jsonLdString, organizationLd, softwareLd, websiteLd } from "@/lib/seo";
import { homeFontVars } from "@/components/home/fonts";
import { HomeNav } from "@/components/home/nav";
import { Hero } from "@/components/home/hero";
import { FinalCta, HowItWorks, Languages, Leads, Trust, WorksOn } from "@/components/home/sections";
import { Pricing } from "@/components/home/pricing";
import { Booking } from "@/components/home/booking";
import { Faq, homeFaqs } from "@/components/home/faq";
import { HomeFooter } from "@/components/home/footer";

export const metadata: Metadata = {
  // absolute: the layout's "%s · Botly" template would repeat the brand.
  title: { absolute: "Botly: AI customer support in your customers' language" },
  description: `AI support assistant trained on your website. Answers customers in English, Tamil and Hindi, books appointments and emails you every lead. Free plan, paid plans from ₹${plans().starter.priceInr.toLocaleString("en-IN")}/month.`,
  robots: { index: true, follow: true },
  // One address for search engines: the old vercel.app host and www serve the same page.
  alternates: { canonical: "/" },
  keywords: ["AI chatbot for website", "customer support chatbot India", "Tamil chatbot", "Hindi chatbot", "WhatsApp lead notifications", "Shopify chatbot", "WordPress chatbot", "Wix chatbot", "Hinglish chatbot", "Tanglish chatbot"],
  openGraph: { title: "Botly · AI customer support for Indian businesses", description: `Trained on your business. Answers in ${SPOKEN_LANGUAGES}. Emails you every lead.`, type: "website", url: "/", siteName: "Botly", locale: "en_IN" },
  twitter: { card: "summary_large_image", title: "Botly · AI customer support for Indian businesses", description: `Answers in ${SPOKEN_LANGUAGES}. Emails and WhatsApps you every lead.` },
};

// Cream browser chrome on the homepage only; the layout default (white) stays for the app.
export const viewport: Viewport = { themeColor: "#FFF7EC" };

export default function Landing() {
  const jsonLd = graph(organizationLd(), websiteLd(), softwareLd(), faqLd(homeFaqs()));
  return (
    <div id="top" className={`home ${homeFontVars} min-h-screen text-[16px] leading-[1.6] wsm:text-[17px]`}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      <a
        href="#main"
        className="sr-only z-[60] rounded-full bg-ink px-5 py-3 font-bold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Skip to content
      </a>
      <HomeNav />
      <main id="main">
        <Hero />
        <WorksOn />
        <HowItWorks />
        <Languages />
        <Leads />
        <Booking />
        <Trust />
        <Pricing />
        <Faq />
        <FinalCta />
      </main>
      <HomeFooter />
    </div>
  );
}
