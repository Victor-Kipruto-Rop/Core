import { ErrorScreen } from "@/components/error-screen";

export default function NotFound() {
  return (
    <ErrorScreen
      code="404 · Not found"
      description="The page may have moved, or the address may be incomplete."
      title="We can’t find that page."
    />
  );
}
