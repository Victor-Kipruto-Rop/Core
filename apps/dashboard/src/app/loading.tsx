import { LoadingState } from "@/components/ui/feedback";

export default function Loading() {
  return (
    <main className="page-content" id="main-content">
      <LoadingState label="Loading dashboard" />
    </main>
  );
}
