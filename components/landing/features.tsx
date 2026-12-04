import { Doodle, type DoodleName } from "./doodles";
import { body as bodyText, pad, panel, wrap } from "./ui";

const items: { doodle: DoodleName; title: string; body: string }[] = [
  { doodle: "bubble", title: "Voice interviews", body: "Five minutes, any time." },
  { doodle: "hourglass", title: "Timed assessments", body: "Multiple choice, when needed." },
  { doodle: "eye", title: "Scored against the role", body: "Checked against the job description." },
  { doodle: "flower", title: "Resume to profile", body: "Upload once, profile fills in." },
  { doodle: "page", title: "ATS-ready PDF", body: "Export your profile as a resume." },
  { doodle: "spiral", title: "Applicant pipeline", body: "Submission to shortlist, one place." },
  { doodle: "badge", title: "Verified companies", body: "One domain, one work email." },
  { doodle: "heart", title: "Free", body: "Profiles, jobs and applications." },
];

/* Rex's 4x2 icon grid. Two columns on phones (one column made eight items a very long scroll), with smaller type there. */
export function Features() {
  return (
    <section aria-labelledby="features-title" className={`${panel} ${pad}`}>
      <div className={wrap}>
        <h2 id="features-title" className="sr-only">
          Features
        </h2>
        <ul className="grid grid-cols-2 gap-x-4 gap-y-[clamp(28px,3.5vw,48px)] sm:gap-x-6 lg:grid-cols-4">
          {items.map(({ doodle, title, body }) => (
            <li key={title} className="doodle-host flex flex-col items-center text-center">
              <Doodle name={doodle} className="size-9 text-foreground sm:size-10" />
              <h3 className="mt-3.5 text-(length:--fs-body-lg) leading-[1.3] font-normal tracking-[-0.01em] sm:mt-4">
                {title}
              </h3>
              <p className={`${bodyText} mt-1 max-w-[17rem] text-balance text-muted`}>{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
