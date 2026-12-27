"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Search, Menu, X, ExternalLink } from "lucide-react";
import { CoreWordmark } from "@/components/core-mark";
import type { DocsArticle, DocsSearchEntry } from "@/lib/docs-content";
import {
  API_DOCS_URL,
  BRAND,
  SOURCE_CODE_URL,
  dashboardHref,
} from "@/lib/site";

type DocsSearchContextValue = {
  openSearch: () => void;
};

const DocsSearchContext = createContext<DocsSearchContextValue | null>(null);

export function useDocsSearch(): DocsSearchContextValue {
  const context = useContext(DocsSearchContext);
  if (!context) {
    throw new Error("Documentation search must be used inside DocsChrome.");
  }
  return context;
}

function articleHref(slug: string): string {
  return `/docs/${slug}`;
}

function headingHref(heading: string): string {
  return `#${heading
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")}`;
}

function searchEntries(
  entries: DocsSearchEntry[],
  query: string,
  category: string,
  version: string,
): Array<{ entry: DocsSearchEntry; heading: string; snippet: string }> {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];

  return entries
    .filter(
      (entry) =>
        (category === "All" || entry.category === category) &&
        entry.version === version,
    )
    .map((entry) => {
      const title = entry.title.toLowerCase();
      const description = entry.description.toLowerCase();
      const keywords = entry.keywords.join(" ").toLowerCase();
      const heading = entry.headings.find((item) =>
        terms.some((term) => item.toLowerCase().includes(term)),
      );
      const searchable = `${title} ${description} ${keywords} ${entry.headings.join(" ")} ${entry.content}`.toLowerCase();
      const score = terms.reduce((total, term) => {
        if (title.includes(term)) return total + 8;
        if (entry.headings.some((item) => item.toLowerCase().includes(term))) {
          return total + 5;
        }
        if (keywords.includes(term)) return total + 4;
        if (description.includes(term)) return total + 3;
        if (entry.content.toLowerCase().includes(term)) return total + 1;
        return total;
      }, 0);

      const content = entry.content.toLowerCase();
      const firstMatch = terms
        .map((term) => content.indexOf(term))
        .filter((index) => index >= 0)
        .sort((left, right) => left - right)[0];
      const snippet =
        firstMatch === undefined
          ? entry.description
          : `…${entry.content.slice(Math.max(firstMatch - 70, 0), firstMatch + 150)}…`;

      return {
        entry,
        heading: heading ?? "Overview",
        snippet,
        score: terms.every((term) => searchable.includes(term)) ? score : 0,
      };
    })
    .filter((result) => result.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 12);
}

function highlightText(text: string, query: string): ReactNode {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return text;
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "gi");

  return text.split(pattern).map((part, index) =>
    terms.some((term) => part.toLowerCase() === term.toLowerCase()) ? (
      <mark key={`${part}-${index}`}>{part}</mark>
    ) : (
      part
    ),
  );
}

function DocsSearchDialog({
  entries,
  open,
  onClose,
}: {
  entries: DocsSearchEntry[];
  open: boolean;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [selected, setSelected] = useState(0);
  const version = entries[0]?.version ?? "Current";
  const categories = useMemo(
    () => ["All", ...new Set(entries.map((entry) => entry.category))],
    [entries],
  );
  const results = useMemo(
    () => searchEntries(entries, query, category, version),
    [entries, query, category, version],
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      inputRef.current?.focus();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    setSelected(0);
  }, [query, category]);

  function navigateToResult(index: number) {
    const result = results[index];
    if (!result) return;
    const heading = result.entry.headings.includes(result.heading)
      ? headingHref(result.heading)
      : "";
    router.push(`${articleHref(result.entry.slug)}${heading}`);
    onClose();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected((current) => Math.min(current + 1, results.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected((current) => Math.max(current - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      navigateToResult(selected);
    }
  }

  return (
    <dialog
      aria-label="Search Core documentation"
      className="docs-search-dialog"
      onClose={onClose}
      ref={dialogRef}
    >
      <div className="docs-search-panel">
        <div className="docs-search-controls">
          <label className="docs-search-input">
            <Search aria-hidden="true" size={19} />
            <span className="visually-hidden">Search documentation</span>
            <input
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search guides, concepts and connectors"
              ref={inputRef}
              type="search"
              value={query}
            />
            <kbd>ESC</kbd>
          </label>
          <label className="visually-hidden" htmlFor="docs-search-category">
            Filter by category
          </label>
          <select
            id="docs-search-category"
            onChange={(event) => setCategory(event.target.value)}
            value={category}
          >
            {categories.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </div>
        <div aria-live="polite" className="docs-search-results">
          {query.trim() && results.length === 0 ? (
            <p className="docs-search-empty">
              No matching documentation. Try a connector name or broader term.
            </p>
          ) : !query.trim() ? (
            <p className="docs-search-empty">
              Search titles, headings, article text and keywords.
            </p>
          ) : (
            <ul>
              {results.map((result, index) => (
                <li key={result.entry.slug}>
                  <button
                    aria-current={selected === index ? "true" : undefined}
                    className={selected === index ? "is-selected" : undefined}
                    onClick={() => navigateToResult(index)}
                    onMouseEnter={() => setSelected(index)}
                    type="button"
                  >
                    <span className="docs-search-result-meta">
                      {result.entry.category} · v{result.entry.version}
                    </span>
                    <strong>{result.entry.title}</strong>
                    <span className="docs-search-result-heading">
                      {result.heading}
                    </span>
                    <span className="docs-search-snippet">
                      {highlightText(result.snippet, query)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="docs-search-hint">
          <kbd>↑</kbd> <kbd>↓</kbd> to navigate <kbd>↵</kbd> to open{" "}
          <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> to search
        </p>
      </div>
    </dialog>
  );
}

function DocsSidebar({
  articles,
  mobileOpen,
  onNavigate,
  onClose,
}: {
  articles: DocsArticle[];
  mobileOpen: boolean;
  onNavigate: () => void;
  onClose: () => void;
}) {
  const pathname = usePathname();
  const groups = useMemo(() => {
    const map = new Map<string, DocsArticle[]>();
    for (const article of articles) {
      const current = map.get(article.category) ?? [];
      current.push(article);
      map.set(article.category, current);
    }
    return [...map.entries()];
  }, [articles]);

  return (
    <aside
      aria-label="Documentation navigation"
      className={`docs-sidebar${mobileOpen ? " is-open" : ""}`}
      id="docs-sidebar"
    >
      <div className="docs-sidebar-heading">
        <span>Documentation</span>
        <button
          aria-label="Close documentation navigation"
          className="docs-mobile-close"
          onClick={onClose}
          type="button"
        >
          <X aria-hidden="true" size={19} />
        </button>
      </div>
      <Link
        aria-current={pathname === "/docs" ? "page" : undefined}
        className={`docs-sidebar-home${pathname === "/docs" ? " is-active" : ""}`}
        href="/docs"
        onClick={onNavigate}
      >
        Documentation home
      </Link>
      <nav aria-label="Documentation pages" className="docs-sidebar-groups">
        {groups.map(([category, items]) => {
          const categoryActive = items.some(
            (article) => pathname === articleHref(article.slug),
          );
          return (
            <details
              className="docs-sidebar-group"
              open={categoryActive || undefined}
              key={category}
            >
              <summary>{category}</summary>
              <ul>
                {items.map((article) => {
                  const active = pathname === articleHref(article.slug);
                  return (
                    <li key={article.slug}>
                      <Link
                        aria-current={active ? "page" : undefined}
                        className={active ? "is-active" : undefined}
                        href={articleHref(article.slug)}
                        onClick={onNavigate}
                      >
                        {article.title}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
        <Link
          aria-current={pathname === "/docs/api" ? "page" : undefined}
          className={`docs-sidebar-api${pathname === "/docs/api" ? " is-active" : ""}`}
          href="/docs/api"
          onClick={onNavigate}
        >
          API reference
        </Link>
      </nav>
      <div className="docs-sidebar-version">
        <span>Documentation version</span>
        <strong>v{articles[0]?.version ?? "0.1.0"} · Current</strong>
      </div>
    </aside>
  );
}

function DocsTableOfContents() {
  const pathname = usePathname();
  const [headings, setHeadings] = useState<
    Array<{ id: string; text: string; level: number }>
  >([]);
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    const elements = [...document.querySelectorAll<HTMLElement>(
      ".docs-markdown h2[id], .docs-markdown h3[id]",
    )];
    setHeadings(
      elements.map((element) => ({
        id: element.id,
        text: element.innerText,
        level: element.tagName === "H3" ? 3 : 2,
      })),
    );
    setActiveId(elements[0]?.id ?? "");
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((left, right) => left.boundingClientRect.top - right.boundingClientRect.top);
        if (visible[0]?.target instanceof HTMLElement) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: "-120px 0px -70% 0px" },
    );
    elements.forEach((element) => observer.observe(element));
    return () => observer.disconnect();
  }, [pathname]);

  if (headings.length === 0) {
    return (
      <aside aria-label="On this page" className="docs-toc">
        <p className="docs-toc-title">On this page</p>
        <span className="docs-toc-empty">Choose a guide to see its sections.</span>
      </aside>
    );
  }

  return (
    <aside aria-label="On this page" className="docs-toc">
      <p className="docs-toc-title">On this page</p>
      <nav>
        <ul>
          {headings.map((heading) => (
            <li
              className={heading.level === 3 ? "is-nested" : undefined}
              key={heading.id}
            >
              <a
                aria-current={activeId === heading.id ? "location" : undefined}
                className={activeId === heading.id ? "is-active" : undefined}
                href={`#${heading.id}`}
                onClick={() => setActiveId(heading.id)}
              >
                {heading.text}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}

function DocsHeader({
  onOpenSearch,
  onToggleSidebar,
  mobileSidebarOpen,
  menuButtonRef,
}: {
  onOpenSearch: () => void;
  onToggleSidebar: () => void;
  mobileSidebarOpen: boolean;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <header className="docs-header">
      <div className="docs-header-inner">
        <button
          aria-label="Open documentation navigation"
          aria-controls="docs-sidebar"
          aria-expanded={mobileSidebarOpen}
          className="docs-mobile-menu"
          onClick={onToggleSidebar}
          ref={menuButtonRef}
          type="button"
        >
          <Menu aria-hidden="true" size={20} />
        </button>
        <Link aria-label={`${BRAND.name} home`} className="docs-brand" href="/">
          <CoreWordmark />
        </Link>
        <Link className="docs-brand-label" href="/docs">
          Documentation
        </Link>
        <button
          aria-keyshortcuts="Control+K Meta+K"
          className="docs-search-trigger"
          onClick={onOpenSearch}
          type="button"
        >
          <Search aria-hidden="true" size={16} />
          <span>Search documentation</span>
          <kbd>Ctrl K</kbd>
        </button>
        <label className="docs-version-picker">
          <span className="visually-hidden">Documentation version</span>
          <select aria-label="Documentation version" defaultValue="0.1.0" disabled>
            <option value="0.1.0">v0.1.0 · Current</option>
          </select>
        </label>
        <nav aria-label="Documentation resources" className="docs-header-links">
          {API_DOCS_URL ? (
            <a href={API_DOCS_URL} rel="noreferrer" target="_blank">
              API reference <ExternalLink aria-hidden="true" size={13} />
            </a>
          ) : (
            <Link href="/docs/api">API reference</Link>
          )}
          {SOURCE_CODE_URL && (
            <a href={SOURCE_CODE_URL} rel="noreferrer" target="_blank">
              GitHub
            </a>
          )}
          <Link href="/status">Status</Link>
          <Link href="/">Core</Link>
        </nav>
        <div className="docs-header-actions">
          <a href={dashboardHref("/api/auth/login?prompt=login")}>Sign in</a>
          <a
            className="docs-get-started"
            href={dashboardHref("/api/auth/register")}
          >
            Get started
          </a>
        </div>
      </div>
    </header>
  );
}

export function DocsSearchLauncher({
  className,
  label = "Search documentation",
}: {
  className?: string;
  label?: string;
}) {
  const { openSearch } = useDocsSearch();
  return (
    <button
      aria-keyshortcuts="Control+K Meta+K"
      className={className ?? "docs-search-launcher"}
      onClick={openSearch}
      type="button"
    >
      <Search aria-hidden="true" size={18} />
      <span>{label}</span>
      <kbd>Ctrl K</kbd>
    </button>
  );
}

export function DocsChrome({
  articles,
  searchIndex,
  children,
}: {
  articles: DocsArticle[];
  searchIndex: DocsSearchEntry[];
  children: ReactNode;
}) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const closeMobileSidebar = useCallback(() => {
    setMobileSidebarOpen(false);
    menuButtonRef.current?.focus();
  }, []);
  const contextValue = useMemo(() => ({ openSearch }), [openSearch]);

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      } else if (event.key === "Escape" && mobileSidebarOpen) {
        setMobileSidebarOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [mobileSidebarOpen]);

  return (
    <DocsSearchContext.Provider value={contextValue}>
      <div className="docs-shell">
        <DocsHeader
          menuButtonRef={menuButtonRef}
          mobileSidebarOpen={mobileSidebarOpen}
          onOpenSearch={openSearch}
          onToggleSidebar={() => setMobileSidebarOpen((open) => !open)}
        />
        <div className="docs-workspace">
          <DocsSidebar
            articles={articles}
            mobileOpen={mobileSidebarOpen}
            onClose={closeMobileSidebar}
            onNavigate={() => setMobileSidebarOpen(false)}
          />
          {mobileSidebarOpen && (
            <button
              aria-label="Close documentation navigation"
              className="docs-sidebar-scrim"
              onClick={closeMobileSidebar}
              type="button"
            />
          )}
          <div className="docs-content-column">{children}</div>
          <DocsTableOfContents />
        </div>
        <footer className="docs-footer">
          <span>© {new Date().getFullYear()} {BRAND.name}</span>
          <Link href="/contact">Documentation feedback and support</Link>
          <Link href="/">Back to Core</Link>
        </footer>
        <DocsSearchDialog
          entries={searchIndex}
          onClose={() => setSearchOpen(false)}
          open={searchOpen}
        />
      </div>
    </DocsSearchContext.Provider>
  );
}

export function DocsBreadcrumbs({
  category,
  title,
}: {
  category: string;
  title: string;
}) {
  return (
    <nav aria-label="Breadcrumb" className="docs-breadcrumbs">
      <ol>
        <li>
          <Link href="/docs">Documentation</Link>
        </li>
        <li>{category}</li>
        <li aria-current="page">{title}</li>
      </ol>
    </nav>
  );
}
