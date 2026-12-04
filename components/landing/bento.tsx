import { ArrowRight, BadgeCheck, FileDown } from "lucide-react";
import type { ReactNode } from "react";
import { Icon, icons } from "@/components/ui";
import { iconProps, lede, panel, strong, wrap } from "./ui";

/* 2x2 bento after Rex: each cell is its own panel, product mock on top, two-tone copy below.
   Cells are row-span-2 subgrids so the copy lines up across a row whatever the mock's height. */

// A product card floating on the panel: one step lighter than the surface in dark, white with a soft lift in light
const card =
  "rounded-xl border border-white/[0.07] bg-[#232323] shadow-[0_1px_2px_rgb(0_0_0/0.25),0_16px_36px_-12px_rgb(0_0_0/0.6)] light:border-black/[0.08] light:bg-white light:shadow-[0_1px_2px_rgb(28_28_25/0.06),0_16px_36px_-14px_rgb(28_28_25/0.2)]";
const chip = "rounded-full bg-foreground/[0.07] px-2 py-0.5 text-[11px] text-foreground";
const line = "h-1 rounded-full bg-foreground/15";

function Avatar({ i, c, size = "size-8 text-[11px]" }: { i: string; c: string; size?: string }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-medium text-white ${c} ${size}`}>{i}</span>
  );
}

function Cell({ title, body, visual }: { title: string; body: string; visual: ReactNode }) {
  return (
    <article className={`${panel} row-span-2 grid grid-cols-1 grid-rows-subgrid gap-0`}>
      <div
        aria-hidden
        className="flex min-h-[clamp(220px,24vw,320px)] items-center justify-center px-5 pt-[clamp(28px,3.5vw,48px)] pb-6 select-none"
      >
        {visual}
      </div>
      <div className={`${wrap} pb-[clamp(28px,3.5vw,48px)]`}>
        <div className={`${lede} max-w-[36rem]`}>
          <h3 className={`inline ${strong}`}>{title}</h3> {body}
        </div>
      </div>
    </article>
  );
}

const shortlist = [
  ["Priya Nair", "PN", "bg-sky-600", 92, "Strong fit"],
  ["Daniel Okafor", "DO", "bg-amber-600", 86, "Strong fit"],
  ["Meera Iyer", "MI", "bg-violet-600", 71, "Possible fit"],
] as const;

function BothSides() {
  return (
    <div className="relative h-[270px] w-full max-w-[420px]">
      <div className={`${card} absolute top-0 left-0 w-[58%] p-4`}>
        <Avatar i="PN" c="bg-sky-600" size="size-10 text-[13px]" />
        <p className="mt-3 truncate text-[14px] font-medium">Priya Nair</p>
        <p className="truncate text-[12px] text-muted">Senior Backend Engineer</p>
        <p className="-mx-4 mt-3 flex items-center gap-1.5 border-t border-dashed border-foreground/10 px-4 pt-3 text-[12px] text-muted">
          <Icon d={icons.check} size={14} className="shrink-0 text-success" />
          Interview completed
        </p>
      </div>
      <div className={`${card} absolute right-0 bottom-0 w-[62%] py-2`}>
        <p className="truncate px-3 pt-1 pb-2 text-[12px] text-muted">Shortlist, Senior Backend Engineer</p>
        {shortlist.map(([name, i, c, score, fit]) => (
          <div
            key={name}
            className="flex items-center gap-2 border-t border-dashed border-foreground/10 px-3 py-2 text-[12px]"
          >
            <Avatar i={i} c={c} size="size-6 text-[9px]" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{name}</span>
              <span className={`block truncate ${fit === "Strong fit" ? "text-success" : "text-foreground"}`}>
                {fit}
              </span>
            </span>
            <span className="text-[13px] font-medium tabular-nums">{score}/100</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Resume() {
  return (
    <div className="flex w-full max-w-[420px] items-center gap-2 sm:gap-4">
      <div className={`${card} flex aspect-[1/1.32] w-[72px] shrink-0 flex-col gap-1.5 rounded-md! p-2.5 sm:w-[92px]`}>
        <span className="h-1.5 w-3/5 rounded-full bg-foreground/35" />
        <span className={`${line} w-2/5`} />
        <span className={`${line} mt-1.5 w-full`} />
        <span className={`${line} w-11/12`} />
        <span className={`${line} w-4/5`} />
        <span className={`${line} mt-1.5 w-full`} />
        <span className={`${line} w-3/4`} />
        <span className={`${line} w-5/6`} />
        <span className="mt-auto text-[8px] font-medium text-muted">PDF</span>
      </div>
      <ArrowRight {...iconProps} className="size-4 shrink-0 text-muted" />
      <div className={`${card} relative min-w-0 flex-1 p-4`}>
        <div className="flex items-center gap-3">
          <Avatar i="AM" c="bg-emerald-600" size="size-10 text-[13px]" />
          <div className="min-w-0">
            <p className="truncate text-[14px] font-medium">Aarav Mehta</p>
            <p className="truncate text-[12px] text-muted">Product Designer · 6 years</p>
          </div>
        </div>
        <div className="-mx-4 mt-3 border-t border-dashed border-foreground/10 px-4 pt-3 text-[12px]">
          <p className="truncate font-medium">Senior Product Designer</p>
          <p className="truncate text-muted">Razorpay, 2022 to now</p>
          <p className="mt-2 truncate font-medium">Product Designer</p>
          <p className="truncate text-muted">Swiggy, 2019 to 2022</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-1">
          <span className={chip}>Figma</span>
          <span className={chip}>Design systems</span>
          <span className={chip}>Prototyping</span>
        </div>
        <span className="absolute -bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-foreground px-2.5 py-1 text-[11px] font-medium text-background shadow-sm">
          <FileDown {...iconProps} strokeWidth={1.75} className="size-3" />
          Export PDF
        </span>
      </div>
    </div>
  );
}

const roles = [
  ["Senior Backend Engineer", "Pune, hybrid", "2d"],
  ["Product Designer", "Remote, India", "5d"],
] as const;

function Company() {
  return (
    <div className={`${card} w-full max-w-[380px] overflow-hidden`}>
      <div className="h-16 bg-[#2a3644] light:bg-[#dfe7ef]" />
      <div className="px-4 pb-1">
        <span className="-mt-6 grid size-12 place-items-center rounded-lg border-2 border-[#232323] bg-[#0f766e] text-[14px] font-medium text-white light:border-white">
          N
        </span>
        <p className="mt-2 flex items-center gap-1 text-[15px] font-medium">
          Northwind Labs
          <BadgeCheck strokeWidth={1.75} aria-hidden className="size-4 shrink-0 text-link" />
        </p>
        <p className="text-[12px] text-muted">northwindlabs.com</p>
        <p className="mt-3 text-[12px] text-muted">3 open roles</p>
      </div>
      {roles.map(([role, place, age]) => (
        <div
          key={role}
          className="flex items-center gap-3 border-t border-dashed border-foreground/10 px-4 py-2.5 text-[12px] first-of-type:mt-2"
        >
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] font-medium">{role}</span>
            <span className="block truncate text-muted">{place}</span>
          </span>
          <span className="text-muted">{age}</span>
        </div>
      ))}
    </div>
  );
}

function Feed() {
  return (
    <div className="relative w-full max-w-[400px] pt-5">
      {/* the next post, peeking from behind */}
      <div className={`${card} absolute inset-x-5 top-0 h-24 opacity-60`} />
      <div className={`${card} relative p-4`}>
        <div className="flex items-center gap-3">
          <Avatar i="SR" c="bg-rose-600" size="size-9 text-[12px]" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14px] font-medium">Sana Rizvi</p>
            <p className="truncate text-[12px] text-muted">Engineering Manager at Northwind Labs</p>
          </div>
          <span className="text-[12px] text-muted">2h</span>
        </div>
        <p className="mt-3 line-clamp-3 text-[13px] leading-[1.5] text-pretty">
          Shipped offline mode for the field app today. Six months of sync edge cases, and it finally holds up.
        </p>
        <div className="-mx-4 mt-3 flex items-center justify-between border-t border-dashed border-foreground/10 px-4 pt-2 text-[13px] text-muted">
          {(
            [
              [icons.comment, "6"],
              [icons.repost, "3"],
              [icons.like, "24"],
              [icons.share, ""],
            ] as const
          ).map(([d, n]) => (
            <span key={d} className="inline-flex h-9 items-center gap-1.5">
              <Icon d={d} size={18} />
              {n}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Bento() {
  return (
    <section aria-labelledby="bento-title" className="grid grid-cols-1 gap-2 lg:grid-cols-2">
      <h2 id="bento-title" className="sr-only">
        What you get
      </h2>
      <Cell
        title="Made for both sides."
        body="Candidates are judged on experience, not keywords. Recruiters get a shortlist, not phone screens."
        visual={<BothSides />}
      />
      <Cell
        title="Profiles from resumes."
        body="Upload a resume to fill your profile. Export it as an ATS-friendly PDF."
        visual={<Resume />}
      />
      <Cell
        title="Verified company pages."
        body="One domain, verified by work email. Only verified pages can post jobs."
        visual={<Company />}
      />
      <Cell title="A professional network." body="Posts, replies, reactions and follows." visual={<Feed />} />
    </section>
  );
}
