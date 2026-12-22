import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Link for the signed-in app. next/link asks the server for every link that scrolls into view, which on a feed meant
 * about 17 full layout renders per screen. Here <Prefetch> (components/prefetch.tsx) decides instead: one skeleton per
 * route, and the page itself once you aim at a link.
 */
export default function Link(props: ComponentProps<typeof NextLink>) {
  return <NextLink prefetch={false} {...props} />;
}
