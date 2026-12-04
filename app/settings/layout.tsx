import type { ReactNode } from "react";
import { MadeBy } from "@/components/made-by";
import InLayout from "@/app/in/layout";

// Same nav rail and centered column as profiles, with the signature under every settings page
export default function SettingsLayout({ children }: { children: ReactNode }) {
  return (
    <InLayout>
      {children}
      <MadeBy className="px-4 py-8 text-center" />
    </InLayout>
  );
}
