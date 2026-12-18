"use client";
import { useEffect, useRef } from "react";

/* Landing doodles: filled, slightly lopsided icons in a hand-drawn style (spark, eye, heart, spiral, flower,
   plus bubble, hourglass, page and seal drawn the same way), in a 48-unit box.
   Each is a tiny character: it rests most of each loop, then does one small move with a wind-up and an
   overshoot (squash and stretch kept within 5-10%), and the loops are staggered so neighbours rarely move together.
   Hovering the item (`doodle-host`) gives a springy pop. The shared "line boil" (Squigglevision) makes each look
   redrawn by hand: a feTurbulence + feDisplacementMap filter roughens the edges, and the CSS steps between three
   noise seeds about six times a second. The filters and CSS live in <DoodleDefs />, rendered once by the landing page.
   Reduced motion: nothing moves, the edges keep the first seed. Off screen: paused. */

export const doodleCss = `
.doodle{display:block;width:100%;height:100%;overflow:visible;transition:transform .5s cubic-bezier(.34,1.56,.64,1)}
.doodle *{transform-box:view-box;transform-origin:24px 24px}
.doodle-boil{filter:url(#doodle-boil-0);animation:doodle-boil .5s steps(1) infinite}
.doodle-spark{animation:doodle-twinkle 4s ease-in-out infinite}
.doodle-lid{animation:doodle-blink 5.5s ease-in-out .6s infinite}
.doodle-iris{animation:doodle-look 5.5s ease-in-out .6s infinite}
.doodle-heart{transform-origin:24px 26px;animation:doodle-beat 2.6s ease-in-out infinite}
.doodle-spiral{animation:doodle-wind 5s cubic-bezier(.45,0,.2,1) infinite}
.doodle-flower{animation:doodle-breeze 4.8s ease-in-out infinite}
.doodle-bubble{transform-origin:9px 40px;animation:doodle-blab 3.2s ease-in-out infinite}
.doodle-hourglass{animation:doodle-flip 6s cubic-bezier(.45,0,.2,1) infinite}
.doodle-page{transform-origin:24px 43px;animation:doodle-hop 3.8s ease-in-out .3s infinite}
.doodle-badge{animation:doodle-jiggle 4.4s ease-in-out .9s infinite}
.doodle-off,.doodle-off *{animation-play-state:paused!important}
@media (hover:hover) and (pointer:fine){.doodle-host:hover .doodle{transform:scale(1.12) rotate(-6deg)}}
@keyframes doodle-boil{0%{filter:url(#doodle-boil-0)}33.3%{filter:url(#doodle-boil-1)}66.6%{filter:url(#doodle-boil-2)}}
@keyframes doodle-twinkle{0%,60%,100%{transform:rotate(0) scale(1)}66%{transform:rotate(-6deg) scale(.88)}76%{transform:rotate(14deg) scale(1.14)}86%{transform:rotate(-3deg) scale(.98)}94%{transform:rotate(1deg) scale(1.01)}}
@keyframes doodle-blink{0%,84%,90%,100%{transform:scaleY(1)}87%,93%{transform:scaleY(.1)}96%{transform:scaleY(1)}}
@keyframes doodle-look{0%,15%,85%,100%{transform:translateX(0)}25%,45%{transform:translateX(-3.5px)}55%,75%{transform:translateX(3px)}}
@keyframes doodle-beat{0%,45%,100%{transform:scale(1)}10%{transform:scale(1.09,1.05)}20%{transform:scale(.98,1.01)}30%{transform:scale(1.06,1.03)}}
@keyframes doodle-wind{0%,55%{transform:rotate(0) scale(1)}65%{transform:rotate(-24deg) scale(.93)}84%{transform:rotate(374deg) scale(1.04)}92%{transform:rotate(356deg) scale(1)}100%{transform:rotate(360deg) scale(1)}}
@keyframes doodle-breeze{0%,100%{transform:rotate(-6deg) scale(1)}50%{transform:rotate(6deg) scale(1.05)}}
@keyframes doodle-blab{0%,55%,100%{transform:scale(1)}62%{transform:scale(1.06,.94)}70%{transform:scale(.96,1.05)}78%{transform:scale(1.04,.97)}86%{transform:scale(.99,1.01)}}
@keyframes doodle-flip{0%,38%{transform:rotate(0)}44%{transform:rotate(-10deg)}52%{transform:rotate(190deg)}58%,88%{transform:rotate(180deg)}91%{transform:rotate(170deg)}97%{transform:rotate(368deg)}100%{transform:rotate(360deg)}}
@keyframes doodle-hop{0%,60%,94%,100%{transform:translateY(0) scale(1) rotate(0)}66%{transform:translateY(0) scale(1.07,.92) rotate(0)}74%{transform:translateY(-4px) scale(.96,1.05) rotate(-4deg)}82%{transform:translateY(0) scale(1.05,.95) rotate(1deg)}88%{transform:translateY(0) scale(.98,1.02) rotate(0)}}
@keyframes doodle-jiggle{0%,62%,90%,100%{transform:rotate(0) scale(1)}66%{transform:rotate(-10deg) scale(1.08)}72%{transform:rotate(8deg) scale(1.06)}78%{transform:rotate(-5deg) scale(1.02)}84%{transform:rotate(2deg) scale(1)}}
@media (prefers-reduced-motion:reduce){.doodle *{animation:none!important}.doodle{transition:none}.doodle-host:hover .doodle{transform:none}}
`;

/** The three boil filters and the doodle CSS. Render once per page, before any <Doodle />. */
export function DoodleDefs() {
  return (
    <>
      <style>{doodleCss}</style>
      <svg width="0" height="0" aria-hidden className="absolute">
        <defs>
          {[1, 7, 13].map((seed, i) => (
            <filter key={seed} id={`doodle-boil-${i}`} x="-15%" y="-15%" width="130%" height="130%">
              <feTurbulence type="fractalNoise" baseFrequency="0.07" numOctaves={2} seed={seed} result="n" />
              <feDisplacementMap in="SourceGraphic" in2="n" scale={1.8} xChannelSelector="R" yChannelSelector="G" />
            </filter>
          ))}
        </defs>
      </svg>
    </>
  );
}

/* Paths generated once from hand-placed points (Catmull-Rom smoothed), kept as literals */
const d = {
  spark:
    "M22.2 3.6L25.6 18.9L34.5 11.1L29 21.6L44.3 21.6L29.7 25.7L36.3 32.2L27.3 29.3L28.6 46L23.2 30.2L16.5 38.6L19.6 28.2L5.5 30.5L18.2 24.1L12.2 19L20.7 19.7Z",
  eyeLid:
    "M3 25.5C3.6 23.6 7.3 19.9 10 18C12.8 16.1 16.2 14.5 19.5 13.8C22.8 13.1 26.8 13.4 30 14C33.2 14.6 36.1 16.1 38.5 17.5C40.9 18.9 44.1 21 44.5 22.5C44.9 24 42.8 25 41 26.5C39.2 28 36.4 30.3 33.5 31.5C30.6 32.8 26.8 33.8 23.5 34C20.2 34.2 16.3 33.5 13.5 32.8C10.7 32 8.3 30.7 6.5 29.5C4.8 28.3 2.4 27.4 3 25.5ZM10.5 24.6C10.8 23.2 14.6 21 17 20C19.4 19 22.3 18.6 25 18.6C27.7 18.6 30.7 19.4 33 20.2C35.3 21 38.7 22.4 38.6 23.6C38.5 24.8 34.9 26.6 32.5 27.6C30.1 28.6 26.8 29.4 24 29.6C21.2 29.8 17.8 29.4 15.5 28.6C13.3 27.8 10.3 26 10.5 24.6Z",
  eyeIris:
    "M30.7 24C30.7 25.2 30 26.6 29.2 27.6C28.5 28.7 27.4 29.7 26.2 30.1C25 30.5 23.4 30.4 22.3 30C21.1 29.6 20 28.6 19.3 27.6C18.5 26.6 17.8 25.2 17.8 24C17.8 22.8 18.4 21.3 19.1 20.3C19.8 19.3 21 18.2 22.2 17.8C23.4 17.5 24.9 17.7 26.1 18.1C27.3 18.5 28.5 19.3 29.3 20.3C30.1 21.3 30.7 22.8 30.7 24Z",
  heart:
    "M23 42.5C20.7 41.9 17.1 37.7 14.5 35C11.9 32.3 9.1 29.5 7.5 26.5C5.9 23.5 5 19.8 5 17C5 14.2 6 11.3 7.5 9.5C9 7.8 11.9 6.7 14 6.5C16.1 6.3 18.4 7.3 20 8.5C21.6 9.7 22.6 13.8 23.8 13.8C25.1 13.8 25.8 9.7 27.5 8.4C29.2 7.1 31.8 5.9 34 5.8C36.2 5.7 38.9 6.5 40.5 8C42.1 9.5 43.2 12.4 43.4 15C43.6 17.6 43 20.8 41.8 23.5C40.6 26.3 38.2 29 36 31.5C33.8 34 30.7 36.7 28.5 38.5C26.3 40.3 25.3 43.1 23 42.5Z",
  spiral:
    "M27.2 23.8C27.4 24.3 28.3 25.6 28.3 26.6C28.2 27.5 27.7 28.8 26.9 29.6C26.1 30.5 24.8 31.3 23.5 31.6C22.2 31.8 20.3 31.9 19 31.2C17.6 30.6 16.1 29.1 15.4 27.6C14.7 26.1 14.4 24 14.7 22.1C15 20.3 15.9 18 17.4 16.6C18.8 15.2 21.3 13.9 23.5 13.7C25.7 13.5 28.5 14 30.6 15.2C32.7 16.4 34.9 18.6 35.9 21C37 23.3 37.4 26.6 36.8 29.3C36.2 32 34.5 35.3 32.3 37.1C30.1 39 26.6 40.2 23.5 40.4C20.4 40.6 16.7 39.9 13.9 38.3C11.1 36.6 8.1 33.6 6.7 30.4C5.4 27.3 4.9 22.7 5.9 19.3C6.9 15.9 9.6 12.3 12.5 9.9C15.5 7.5 21.4 6.5 23.5 4.7C25.6 2.9 25 0.1 25.3 -0.8",
  flower:
    "M42.3 24.5C41.8 25 41.2 25.6 40.5 26C39.8 26.4 39.2 26.8 38 27C36.9 27.2 33.9 26.8 33.7 27.2C33.5 27.6 36 28.6 36.8 29.3C37.6 30 38.1 30.8 38.6 31.5C39 32.3 39.4 33.1 39.4 33.7C39.5 34.4 39.1 34.8 39 35.4C38.9 36 38.8 36.7 38.6 37.3C38.4 37.9 38.1 38.4 37.8 38.9C37.4 39.4 37 39.9 36.5 40.2C36.1 40.6 35.6 40.9 35 41.2C34.5 41.4 33.9 41.6 33.3 41.7C32.7 41.8 32 41.8 31.4 41.7C30.7 41.7 30.1 41.5 29.4 41.2C28.8 41 28.2 40.6 27.6 40.1C27 39.6 26.4 39.2 25.9 38.2C25.3 37.3 24.9 34.5 24.4 34.4C24 34.4 23.8 36.9 23.4 37.8C23 38.7 22.4 39.4 21.9 40C21.4 40.6 20.8 40.8 20.1 41.4C19.5 41.9 18.6 42.9 17.9 43.3C17.2 43.6 16.5 43.5 15.9 43.5C15.2 43.5 14.5 43.4 13.9 43.2C13.3 43.1 12.7 42.8 12.2 42.4C11.6 42.1 11.1 41.7 10.7 41.2C10.3 40.7 9.9 40.2 9.6 39.6C9.3 39 9.1 38.3 9 37.6C8.8 37 8.8 36.2 8.9 35.5C9 34.7 9.1 34 9.5 33.2C9.8 32.4 10.1 31.6 10.9 30.8C11.8 29.9 14.6 28.5 14.5 28.1C14.5 27.6 11.8 28.3 10.6 28.2C9.5 28.1 8.6 27.8 7.8 27.4C6.9 27.1 6.1 26.6 5.7 26.1C5.3 25.7 5.4 25.1 5.1 24.5C4.9 23.9 4.5 23.3 4.3 22.7C4.1 22.1 4 21.5 4 20.9C4 20.3 4.1 19.6 4.2 19C4.4 18.5 4.6 17.9 4.9 17.3C5.2 16.8 5.6 16.3 6.1 15.9C6.5 15.4 7 15 7.6 14.7C8.2 14.4 8.8 14.1 9.5 14C10.2 13.8 10.9 13.7 11.7 13.8C12.5 13.9 13.3 13.9 14.3 14.4C15.3 14.8 17.4 16.9 17.8 16.7C18.2 16.5 16.8 14.3 16.6 13.3C16.4 12.2 16.4 11.3 16.5 10.5C16.6 9.7 16.8 9.1 17.1 8.3C17.3 7.5 17.6 6.6 18 5.9C18.4 5.3 18.9 4.9 19.4 4.5C20 4.2 20.6 3.9 21.2 3.7C21.8 3.4 22.4 3.3 23 3.3C23.7 3.2 24.3 3.3 24.9 3.4C25.6 3.5 26.2 3.8 26.8 4.1C27.3 4.4 27.9 4.8 28.4 5.3C28.9 5.7 29.3 6.3 29.7 6.9C30.1 7.6 30.4 8.3 30.6 9.1C30.8 9.9 31 10.7 30.8 11.8C30.6 13 29.3 15.8 29.6 16.1C29.9 16.4 31.6 14.3 32.6 13.7C33.5 13.2 34.4 12.9 35.3 12.7C36.1 12.5 37 12.5 37.7 12.5C38.4 12.6 39 12.9 39.6 13.2C40.2 13.4 40.8 13.7 41.4 14.1C41.9 14.5 42.3 15 42.7 15.5C43.1 16 43.4 16.5 43.7 17.1C43.9 17.7 44 18.3 44.1 19C44.2 19.6 44.2 20.2 44 20.9C43.9 21.5 43.7 22.1 43.4 22.7C43.2 23.4 42.8 24 42.3 24.5ZM20.3 24a4.3 4.3 0 1 0 8.6 0a4.3 4.3 0 1 0 -8.6 0Z",
  bubble:
    "M6 20C6.4 17.3 6.9 12.8 9 10.5C11.1 8.2 14.9 6.7 18.5 6C22.1 5.3 27 5.5 30.5 6.3C34 7.1 37.4 8.8 39.5 11C41.6 13.2 42.9 16.6 43 19.5C43.1 22.4 42 26.3 40 28.5C38 30.8 34.3 32.1 31 33C27.7 33.9 22.8 33.6 20 33.6C17.3 33.6 16.5 31.9 14.5 33C12.5 34.1 8.9 40.8 8 40.5C7.1 40.3 9.4 33.8 9.2 31.5C9 29.3 7.3 28.9 6.8 27C6.3 25.1 5.6 22.8 6 20ZM12.9 20a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0ZM21.7 19.7a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0ZM30.4 19.4a2.6 2.6 0 1 0 5.2 0a2.6 2.6 0 1 0 -5.2 0Z",
  hourglass:
    "M9.5 4.6C11 4.2 21.1 4 24 4C26.9 4 37 4.4 38.5 4.8C40 5.2 40.1 7.6 38.6 8C37.1 8.4 26.9 8.4 24 8.4C21.1 8.4 10.8 8.3 9.4 7.9C8 7.5 8 5 9.5 4.6ZM9.5 39.6C11 39.2 21.1 39 24 39C26.9 39 37 39.4 38.5 39.8C40 40.2 40.1 42.6 38.6 43C37.1 43.4 26.9 43.4 24 43.4C21.1 43.4 10.8 43.3 9.4 42.9C8 42.5 8 40 9.5 39.6ZM13 9.6C14.2 8.7 21.3 9.2 24 9.2C26.8 9.2 33.8 8.9 35 9.8C36.2 10.7 34.5 14.9 33.5 16.5C32.5 18.1 27.8 21.4 27 22.5C26.2 23.6 26 24.4 26.8 25.5C27.6 26.6 32.6 29.8 33.6 31.5C34.6 33.2 36.4 37.8 35.2 38.8C34 39.8 26.8 39.4 24 39.4C21.2 39.4 14 39.6 12.8 38.6C11.6 37.6 13.6 32.9 14.6 31.2C15.6 29.5 20.4 26.5 21.2 25.4C22 24.3 21.8 23.7 21 22.6C20.2 21.5 15.6 18.2 14.6 16.6C13.6 15 11.8 10.5 13 9.6Z",
  page: "M10.5 7C11.3 5.7 15 5 17 4.8C19 4.6 26.7 3.7 28 5C29.3 6.3 27.2 14.5 28.5 15.8C29.8 17.1 37.8 14.8 39 16.5C40.2 18.2 39.3 27.1 39.2 30C39.1 32.9 39.9 39.6 38.4 41.2C36.9 42.8 29.1 43.3 26 43.4C22.9 43.5 13.4 44 11.5 42.4C9.6 40.8 9.8 33.1 9.6 30C9.4 26.9 9.7 18.7 9.8 16C9.9 13.3 9.7 8.3 10.5 7ZM31.6 5.6C32.1 5.6 38.8 12.5 38.8 13C38.8 13.5 32.3 13.3 31.8 12.8C31.3 12.3 31.1 5.6 31.6 5.6ZM15.5 23.5C16.9 23.2 31.1 22.9 32.5 23.2C33.9 23.4 34 26.2 32.6 26.5C31.2 26.8 16.9 26.9 15.5 26.7C14.1 26.4 14.1 23.8 15.5 23.5ZM15.5 31C16.5 30.7 26.5 30.4 27.5 30.7C28.5 30.9 28.6 33.7 27.6 34C26.6 34.3 16.5 34.5 15.5 34.2C14.5 34 14.5 31.3 15.5 31Z",
  badge:
    "M43.6 24C43.6 24.8 42.7 25.7 41.9 26.4C41.1 27 39.4 27.4 38.8 28C38.1 28.5 38 29 38.1 29.9C38.3 30.7 39.7 32.2 39.9 33.2C40.2 34.2 40.3 35.5 39.7 36C39 36.5 37.3 36.3 36.2 36.2C35.1 36.2 33.8 35.6 33.1 35.9C32.4 36.1 32.3 36.9 32 37.9C31.7 38.9 31.8 40.8 31.3 41.6C30.8 42.5 29.9 43 29 42.8C28.2 42.6 27 41.1 26.2 40.4C25.3 39.7 24.7 38.7 24 38.7C23.3 38.8 22.6 40 21.8 40.6C21 41.2 19.9 42.4 19 42.5C18.2 42.7 17.3 42.1 16.8 41.3C16.3 40.5 16.4 38.7 16.1 37.8C15.7 36.8 15.7 36.1 15 35.8C14.3 35.5 13 36.1 11.9 36.1C10.8 36.1 9 36.5 8.3 36C7.7 35.5 7.8 34.2 8 33.2C8.2 32.2 9.4 30.9 9.6 30C9.8 29.1 9.7 28.6 9.2 28C8.7 27.3 7.3 27 6.6 26.3C5.8 25.6 4.6 24.8 4.5 24C4.5 23.2 5.5 22.3 6.3 21.7C7.1 21 8.8 20.7 9.4 20.1C10 19.5 9.9 19 9.7 18.1C9.5 17.2 8.4 15.9 8.2 14.9C8 13.9 7.7 12.5 8.4 12C9 11.5 10.9 12 12 12C13.1 12 14.3 12.5 15 12.2C15.7 11.9 15.7 11.2 16 10.2C16.3 9.2 16.3 7.3 16.7 6.5C17.2 5.6 18.1 5 19 5.2C19.8 5.4 21 6.9 21.8 7.6C22.7 8.3 23.3 9.4 24 9.4C24.7 9.4 25.3 8.3 26.2 7.6C27 7 28.1 5.7 29 5.5C29.8 5.3 30.7 5.8 31.2 6.6C31.7 7.4 31.7 9.2 32 10.2C32.3 11.1 32.3 12 33 12.3C33.7 12.5 35.1 11.9 36.2 11.8C37.3 11.8 38.9 11.6 39.5 12.1C40.1 12.6 40 13.9 39.8 14.9C39.6 15.9 38.7 17.1 38.5 18C38.3 18.9 38 19.5 38.6 20.1C39.1 20.7 41 21 41.8 21.7C42.7 22.3 43.6 23.2 43.6 24ZM15.6 24.6C15.4 24 18.5 21.6 18.9 21.6C19.3 21.6 21.3 25.3 22 25C22.7 24.7 29.5 16.7 30.2 16.4C30.9 16.1 34.1 18.5 33.6 19.4C33.1 20.3 23.3 31.1 22.2 31.4C21.1 31.7 15.8 25.2 15.6 24.6Z",
};

const shapes = {
  spark: <path className="doodle-spark" d={d.spark} stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />,
  eye: (
    <g className="doodle-lid">
      <path d={d.eyeLid} fillRule="evenodd" />
      <path className="doodle-iris" d={d.eyeIris} />
    </g>
  ),
  heart: <path className="doodle-heart" d={d.heart} />,
  spiral: (
    <path
      className="doodle-spiral"
      d={d.spiral}
      fill="none"
      stroke="currentColor"
      strokeWidth={4.4}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ),
  flower: <path className="doodle-flower" d={d.flower} fillRule="evenodd" />,
  bubble: <path className="doodle-bubble" d={d.bubble} fillRule="evenodd" />,
  hourglass: <path className="doodle-hourglass" d={d.hourglass} />,
  page: <path className="doodle-page" d={d.page} fillRule="evenodd" />,
  badge: <path className="doodle-badge" d={d.badge} fillRule="evenodd" />,
};

export type DoodleName = keyof typeof shapes;

/** One doodle, sized by its wrapper (className). Put `doodle-host` on the item around it for the hover pop. */
export function Doodle({ name, className }: { name: DoodleName; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  // The motions loop forever, so each doodle pauses while off screen
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => el.classList.toggle("doodle-off", !e.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <span className={`block ${className ?? "size-9"}`}>
      <svg ref={ref} viewBox="0 0 48 48" fill="currentColor" aria-hidden className="doodle">
        <g className="doodle-boil">{shapes[name]}</g>
      </svg>
    </span>
  );
}
