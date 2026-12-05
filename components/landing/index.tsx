import { Inter_Tight } from "next/font/google";
import { Bento } from "./bento";
import { DoodleDefs } from "./doodles";
import { Evaluation } from "./evaluation";
import { Faq } from "./faq";
import { Features } from "./features";
import { Footer } from "./footer";
import { Signature } from "./signature";
import { Header } from "./header";
import { Hero } from "./hero";
import { Interview } from "./interview";
import { Statement } from "./statement";
import { Steps } from "./steps";

// Landing text face (Suisse Intl stand-in). Self-hosted by next/font, so only this route loads it. 300/400/500 only.
const interTight = Inter_Tight({ subsets: ["latin"], weight: ["300", "400", "500"], variable: "--font-inter-tight" });

// Schema.org facts for search engines and AI assistants (ChatGPT search, Perplexity, Google). Keep in step with public/llms.txt
const site = "https://hire-excellence.n1m35h.in";
const jsonLd = JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${site}/#org`,
      name: "Hirely AI",
      url: site,
      logo: `${site}/logo-light.png`,
      sameAs: [
        "https://github.com/GitNimay/hire-excellence",
        "https://x.com/kulkarni_nimesh",
        "https://www.linkedin.com/in/nimesh-kulkarni-526401266/",
      ],
    },
    {
      "@type": "WebSite",
      "@id": `${site}/#website`,
      name: "Hirely AI",
      url: site,
      publisher: { "@id": `${site}/#org` },
    },
    {
      "@type": "WebApplication",
      name: "Hirely AI",
      url: site,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      description:
        "AI-first hiring network. An AI runs a five-minute voice interview for every applicant and gives recruiters a ranked shortlist scored against the job description.",
      featureList: [
        "Structured AI voice interviews",
        "Timed multiple-choice assessments",
        "Evaluation against the job description",
        "Profiles from resumes with ATS PDF export",
        "Unified applicant pipeline",
        "Verified company pages",
        "Professional network feed",
      ],
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      publisher: { "@id": `${site}/#org` },
    },
  ],
}).replaceAll("<", "\\u003c");

/* Landing page (reference: superlogical.com). Order: hero, statement, interview, steps, bento, evaluation,
   feature grid, FAQ, closing CTA + footer. Follows the app theme (ThemePicker in the footer). */
export function Landing({ signedIn }: { signedIn: boolean }) {
  const cta = signedIn ? { href: "/dashboard", label: "Dashboard" } : { href: "/sign-up", label: "Get started" };
  return (
    <div
      className={`${interTight.variable} flex min-h-dvh flex-col bg-canvas font-[family-name:var(--font-inter-tight),-apple-system,system-ui,sans-serif] text-foreground`}
    >
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <DoodleDefs />
      <Header cta={cta} signedIn={signedIn} />
      <main id="main" className="flex flex-col gap-2 px-2">
        <Hero cta={cta} />
        <Statement />
        <Interview />
        <Steps />
        <Bento />
        <Evaluation />
        <Features />
        <Faq />
      </main>
      <Footer cta={cta} />
      <Signature />
    </div>
  );
}
