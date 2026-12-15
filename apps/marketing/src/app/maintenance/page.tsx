import { MaintenanceContent } from "@/components/maintenance-content";

export const metadata = {
  title: "Scheduled maintenance",
  robots: { index: false, follow: false },
};

export default function MaintenancePage() {
  return (
    <MaintenanceContent />
  );
}
