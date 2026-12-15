import { ErrorScreen } from "@/components/error-screen";

export const metadata = {
  title: "Service temporarily unavailable",
  robots: { index: false, follow: false },
};

export default function ServiceUnavailablePage() {
  return (
    <ErrorScreen
      code="503 · Temporarily unavailable"
      description="The public site is temporarily unavailable. Please try again later."
      title="We are preparing the site."
    />
  );
}
