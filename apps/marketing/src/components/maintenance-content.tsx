import { StatusPage } from "@/components/status-page";

export function MaintenanceContent() {
  return (
    <StatusPage
      code="503"
      description="We’re making updates to the public site. Please check back soon."
      status="Temporarily unavailable"
      title="Planned maintenance"
    />
  );
}
