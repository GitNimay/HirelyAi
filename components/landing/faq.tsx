import { Plus } from "lucide-react";
import { body, h2, iconProps, pad, panel, wrap } from "./ui";

// Facts from public/llms.txt and the app itself; keep them accurate
const faqs = [
  ["Is it free?", "Yes. Profiles, job posts and applications cost nothing."],
  ["How long is the interview?", "About five minutes, any time before closing."],
  ["Do I need to book a time?", "No. Take it whenever you like before the closing date."],
  [
    "How is my interview scored?",
    "Each answer is checked against the job description. You get a score, a fit rating, strengths and concerns.",
  ],
  ["Who can see my interview?", "Only the recruiters for that position."],
  ["Is the voice interview mandatory?", "No. If the recruiter allows, take a timed multiple-choice test."],
  ["How are companies verified?", "Each page is tied to one domain and verified by a work email."],
  ["Do I have to fill in my profile by hand?", "No. Upload a resume and it fills in."],
  ["Can I export my profile as a resume?", "Yes, as an ATS-friendly PDF."],
  ["Who can post a job?", "Anyone whose company page is verified with a work email on its domain."],
  ["Can recruiters export results?", "Yes. Once interviews are in, the applicant list exports to CSV, PDF or Word."],
  ["Is it only for hiring?", "No. It's also a professional network: posts, replies, reactions and follows."],
  ["How do I sign up?", "With an email code, or with Google, GitHub or X."],
];

const ease = "ease-[cubic-bezier(0.23,1,0.32,1)]";

/* Native <details>: keyboard and screen readers work with no JS. The open animation needs ::details-content and
   interpolate-size (Chromium); elsewhere it opens instantly. overflow-clip, not hidden, so the sticky title works. */
export function Faq() {
  return (
    <section aria-labelledby="faq-title" className={`${panel.replace("overflow-hidden", "overflow-clip")} ${pad}`}>
      <div className={`${wrap} grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] lg:gap-16`}>
        <h2 id="faq-title" className={`${h2} self-start lg:sticky lg:top-24`}>
          Questions
        </h2>
        <div>
          {faqs.map(([q, a]) => (
            <details
              key={q}
              className={`group border-b border-dashed border-foreground/15 [interpolate-size:allow-keywords] last:border-b-0 details-content:h-0 details-content:overflow-clip details-content:transition-[height,content-visibility] details-content:duration-250 details-content:ease-[cubic-bezier(0.23,1,0.32,1)] details-content:[transition-behavior:allow-discrete] open:details-content:h-auto motion-reduce:details-content:transition-none`}
            >
              <summary
                className={`flex cursor-pointer list-none items-center justify-between gap-6 rounded-md py-5 text-(length:--fs-body-lg) leading-[1.3] font-normal tracking-[-0.01em] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden`}
              >
                {q}
                <Plus
                  {...iconProps}
                  strokeWidth={1.5}
                  className={`size-5 shrink-0 text-muted transition-transform duration-200 ${ease} group-open:rotate-45 motion-reduce:transition-none`}
                />
              </summary>
              <p className={`${body} max-w-[60ch] pb-6 text-pretty text-muted`}>{a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
