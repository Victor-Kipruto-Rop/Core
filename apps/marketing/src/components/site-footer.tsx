import Link from "next/link";
import { CoreWordmark } from "@/components/core-mark";
import { BRAND, SOURCE_CODE_URL } from "@/lib/site";

const footerGroups = [
  {
    title: "Platform",
    links: [
      { href: "/product", label: "Product" },
      { href: "/features", label: "Features" },
      { href: "/#solutions", label: "Solutions" },
      { href: "/integrations", label: "Integrations" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/docs", label: "Documentation" },
      { href: "/docs/api", label: "API reference" },
      { href: "/changelog", label: "Changelog" },
      { href: "/status", label: "System status" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/contact", label: "Contact" },
      { href: "/contact?category=partnerships", label: "Partnerships" },
      { href: "/contact?category=technical", label: "Support" },
      { href: "/security", label: "Security" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="site-footer home-footer">
      <div className="site-container">
        <div className="footer-main">
          <div className="footer-brand">
            <Link aria-label="Core home" className="brand-link" href="/">
              <CoreWordmark />
            </Link>
            <p>{BRAND.descriptor}</p>
            <p className="footer-motto">{BRAND.motto}</p>
          </div>
          {footerGroups.map((group) => (
            <div className="footer-group" key={group.title}>
              <h2>{group.title}</h2>
              <ul>
                {group.links.map((link) => (
                  <li key={`${link.label}-${link.href}`}>
                    <Link href={link.href}>{link.label}</Link>
                  </li>
                ))}
                {group.title === "Resources" && SOURCE_CODE_URL && (
                  <li>
                    <a href={SOURCE_CODE_URL} rel="noreferrer" target="_blank">
                      GitHub
                    </a>
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer-bottom">
          <span>© {new Date().getFullYear()} Core</span>
          <span>Built for the work between data and decisions.</span>
        </div>
      </div>
    </footer>
  );
}
