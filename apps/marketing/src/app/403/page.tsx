import { ErrorScreen } from "@/components/error-screen";

export const metadata = {
  title: "Access unavailable",
  robots: { index: false, follow: false },
};

export default function ForbiddenPage() {
  return (
    <ErrorScreen
      code="403 · Access unavailable"
      description="You do not have permission to view this page. Check that you are using the right account or return to the public site."
      title="This page is not available to your account."
    />
  );
}
