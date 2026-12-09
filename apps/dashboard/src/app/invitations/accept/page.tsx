import type { Metadata } from "next";
import { InvitationAcceptance } from "@/features/invitations/invitation-acceptance";

export const metadata: Metadata = {
  title: "Accept workspace invitation",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function InvitationAcceptancePage() {
  return <InvitationAcceptance />;
}
