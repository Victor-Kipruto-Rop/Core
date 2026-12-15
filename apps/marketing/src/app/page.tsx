import { MARKETING_INTEGRATIONS } from "@/lib/integrations";
import { pageMetadata } from "@/lib/site";
import {
  CapabilitiesSection,
  FAQSection,
  HeroSection,
  HowItWorksSection,
  IntegrationLogoStrip,
  IntegrationsSection,
  FinalCTASection,
  ProductOverviewSection,
  SolutionsSection,
} from "@/components/home-sections";

export const metadata = pageMetadata(
  "Unified data infrastructure",
  "Connect supported data sources, build pipelines, monitor workflows and deliver reliable datasets with Core.",
  "/",
);

export default function HomePage() {
  return (
    <main className="home-page" id="main-content">
      <HeroSection />
      <IntegrationLogoStrip />
      <ProductOverviewSection />
      <HowItWorksSection />
      <CapabilitiesSection />
      <SolutionsSection />
      <IntegrationsSection integrations={MARKETING_INTEGRATIONS} />
      <FAQSection />
      <FinalCTASection />
    </main>
  );
}
