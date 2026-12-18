/* eslint-disable @next/next/no-img-element -- static themed art pair; next/image would add a runtime loader for no gain on Workers */
import { Doodle, type DoodleName } from "./doodles";
import { featBody, featTitle, lede, pad, panel, strong, wrap } from "./ui";

const points: { doodle: DoodleName; title: string; body: string }[] = [
  { doodle: "spark", title: "Fit rating", body: "A score and fit rating per candidate, ranked best first." },
  {
    doodle: "eye",
    title: "Strengths and concerns",
    body: "Written reasoning for every score.",
  },
];

/* After Rex's "deep integration" panel: copy bottom-left, generated art bleeding off the right and top edges.
   The art sits on #1c1c1c / white: dark dims it to the #161616 panel (22/28), light darkens white into the warm panel. Below lg it sits above the copy. */
export function Evaluation() {
  // The tiles sit in the art's right two thirds; anchor there so cropping only ever eats the empty side
  const img = "absolute inset-0 size-full object-cover object-right";
  return (
    <section id="evaluation" aria-labelledby="evaluation-title" className={`${panel} relative scroll-mt-20`}>
      <div className="relative h-[clamp(220px,62vw,420px)] lg:absolute lg:inset-y-0 lg:right-0 lg:left-1/2 lg:h-auto">
        <img
          src="/landing/tiles-dark.webp"
          alt=""
          width={1600}
          height={1200}
          loading="lazy"
          decoding="async"
          className={`${img} brightness-[0.786] light:hidden`}
        />
        <img
          src="/landing/tiles-light.webp"
          alt=""
          width={1600}
          height={1200}
          loading="lazy"
          decoding="async"
          className={`${img} hidden mix-blend-darken light:block`}
        />
      </div>
      <div className={`${wrap} ${pad} relative max-lg:pt-8 lg:flex lg:min-h-[clamp(520px,42vw,640px)] lg:items-end`}>
        <div className="lg:w-1/2 lg:pr-[clamp(32px,4vw,64px)]">
          <div className={`${lede} max-w-[36rem]`}>
            <h2 id="evaluation-title" className={`inline ${strong}`}>
              Scored against the role.
            </h2>{" "}
            Each answer is assessed against the job description, so the shortlist reflects the job, not the best resume.
          </div>
          <ul className="mt-[clamp(28px,3vw,40px)] grid grid-cols-2 gap-x-6 gap-y-8 sm:gap-8">
            {points.map(({ doodle, title, body }) => (
              <li key={title} className="doodle-host">
                <Doodle name={doodle} />
                <h3 className={`${featTitle} mt-4`}>{title}</h3>
                <p className={`${featBody} mt-1`}>{body}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
