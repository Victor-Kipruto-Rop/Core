"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { dashboardHref } from "@/lib/site";
import { CoreWordmark } from "@/components/core-mark";

const navigation = [
  { href: "/#product", label: "Product" },
  { href: "/#features", label: "Features" },
  { href: "/#solutions", label: "Solutions" },
  { href: "/#integrations", label: "Integrations" },
  { href: "/pricing", label: "Pricing" },
  { href: "/docs", label: "Docs" },
  { href: "/contact", label: "Contact" },
];

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const pathname = usePathname();
  const [activeHash, setActiveHash] = useState("");

  useEffect(() => {
    setActiveHash(window.location.hash);
    const ids = ["product", "features", "solutions", "integrations"];
    const updateActiveSection = () => {
      const headerOffset = 110;
      let current = "";
      for (const id of ids) {
        const element = document.getElementById(id);
        if (element && element.getBoundingClientRect().top <= headerOffset) {
          current = `#${id}`;
        }
      }
      setActiveHash(current);
    };
    const updateHash = () => setActiveHash(window.location.hash);
    updateActiveSection();
    window.addEventListener("scroll", updateActiveSection, { passive: true });
    window.addEventListener("hashchange", updateHash);
    return () => {
      window.removeEventListener("scroll", updateActiveSection);
      window.removeEventListener("hashchange", updateHash);
    };
  }, [pathname]);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header
      className={
        pathname === "/" ? "site-header home-site-header" : "site-header"
      }
    >
      <div className="site-container header-inner">
        <Link
          aria-label="Core home"
          className="brand-link"
          href="/"
          onClick={closeMenu}
        >
          <CoreWordmark />
        </Link>
        <button
          aria-controls="primary-navigation"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close navigation" : "Open navigation"}
          className="menu-toggle"
          onClick={() => setMenuOpen((open) => !open)}
          type="button"
        >
          <span />
          <span />
        </button>
        <nav
          aria-label="Main navigation"
          className={
            menuOpen ? "primary-navigation is-open" : "primary-navigation"
          }
          id="primary-navigation"
        >
          {navigation.map((item) => (
            <Link
              aria-current={
                item.href.startsWith("/#")
                  ? activeHash === item.href.slice(1)
                    ? "location"
                    : undefined
                  : pathname === item.href
                    ? "page"
                    : undefined
              }
              href={item.href}
              key={item.href}
              onClick={closeMenu}
            >
              {item.label}
            </Link>
          ))}
          <div className="nav-actions">
            <a
              className="nav-sign-in"
              href={dashboardHref("/api/auth/login?prompt=login")}
            >
              Sign in
            </a>
            <a
              className="button button-dark button-small"
              href={dashboardHref("/api/auth/register")}
            >
              Create account
            </a>
          </div>
        </nav>
      </div>
    </header>
  );
}
