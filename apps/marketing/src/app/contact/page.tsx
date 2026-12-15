import { ContactForm } from "@/components/contact-form";
import { pageMetadata } from "@/lib/site";
import "./contact.css";

export const metadata = pageMetadata(
  "Contact Us",
  "Contact Core for general inquiries, technical support, sales, billing and partnerships.",
  "/contact",
);

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string }>;
}) {
  const { category } = await searchParams;
  return (
    <main className="contact-page" id="main-content">
      <div className="contact-content">
        <h1>Contact us</h1>
        <p className="contact-intro">
          Have a question about Core? Send us a message and our team will get back to you.
        </p>
        <ContactForm initialCategory={category} />
      </div>
    </main>
  );
}
