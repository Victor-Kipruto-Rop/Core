"use client";

import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { BRAND } from "@/lib/branding/brand-config";

const sources = [
  { y: 76, label: "REST APIs", icon: "m8 8-4 4 4 4m8-8 4 4-4 4" },
  {
    y: 156,
    label: "Databases",
    icon: "M20 7c0 2-3.6 3.5-8 3.5S4 9 4 7s3.6-3.5 8-3.5 8 1.5 8 3.5ZM4 7v10c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V7M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5",
  },
  {
    y: 236,
    label: "Documents",
    icon: "M8 4h7l5 5v11H8zM15 4v5h5M11 13h6M11 16h6",
  },
  {
    y: 316,
    label: "Streams",
    icon: "M4 12h4l3-7 5 14 3-7h5",
  },
  {
    y: 396,
    label: "Cloud Apps",
    icon: "M7 18h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 9a4.5 4.5 0 0 0 0 9Z",
  },
];

const destinations = [
  {
    y: 76,
    label: "Storage",
    icon: "M7 18h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 9a4.5 4.5 0 0 0 0 9Z",
  },
  {
    y: 156,
    label: "Datasets",
    icon: "M5 6h14v4H5zM5 14h14v4H5zM9 8h.01M9 16h.01",
  },
  {
    y: 236,
    label: "Vector Index",
    icon: "M12 4 5 8v8l7 4 7-4V8l-7-4ZM5 8l7 4 7-4M12 12v8",
  },
  {
    y: 316,
    label: "Knowledge",
    icon: "M5 5.5A3.5 3.5 0 0 1 8.5 2H19v17H8.5A3.5 3.5 0 0 0 5 22zM5 5.5V22",
  },
  {
    y: 396,
    label: "AI Systems",
    icon: "M12 3v3M5.6 5.6l2.1 2.1M3 12h3M5.6 18.4l2.1-2.1M12 18v3M18.4 18.4l-2.1-2.1M18 12h3M18.4 5.6l-2.1-2.1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z",
  },
];

function readMotionPreference() {
  const cookiePreference = document.cookie.match(
    /(?:^|; )core-auth-motion=(paused|playing)(?:;|$)/,
  )?.[1];
  if (cookiePreference) return cookiePreference === "paused";

  try {
    return localStorage.getItem("core-auth-motion") === "paused";
  } catch {
    return false;
  }
}

function persistMotionPreference(paused: boolean) {
  const preference = paused ? "paused" : "playing";
  try {
    localStorage.setItem("core-auth-motion", preference);
  } catch {
    // The cookie remains available if browser storage is disabled.
  }
  document.cookie = `core-auth-motion=${preference}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

export function DataNetwork() {
  const svgRef = useRef<SVGSVGElement>(null);
  const pausedRef = useRef(false);
  const syncMotionRef = useRef<() => void>(() => {});
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [compactViewport, setCompactViewport] = useState(false);
  const [tabHidden, setTabHidden] = useState(false);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof window.matchMedia !== "function") return;

    pausedRef.current = readMotionPreference();
    setPaused(pausedRef.current);
    const motionPreference = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    );
    const compactViewportPreference = window.matchMedia("(max-width: 600px)");
    let flowIndex = 0;
    let flowTimer: number | undefined;
    let flowDeadline = 0;
    let flowRemaining = 0;
    let flowCallback: (() => void) | null = null;
    const travelDuration = 3800;

    const isMotionBlocked = () =>
      pausedRef.current ||
      motionPreference.matches ||
      compactViewportPreference.matches ||
      document.hidden;
    const pauseFlowTimer = () => {
      if (flowTimer === undefined) return;
      window.clearTimeout(flowTimer);
      flowRemaining = Math.max(0, flowDeadline - performance.now());
      flowTimer = undefined;
    };
    const resumeFlowTimer = () => {
      if (flowTimer !== undefined || !flowCallback || isMotionBlocked()) {
        return;
      }
      flowDeadline = performance.now() + flowRemaining;
      flowTimer = window.setTimeout(() => {
        flowTimer = undefined;
        flowRemaining = 0;
        const callback = flowCallback;
        flowCallback = null;
        callback?.();
      }, flowRemaining);
    };
    const scheduleFlowStep = (callback: () => void, delay: number) => {
      if (flowTimer !== undefined) window.clearTimeout(flowTimer);
      flowCallback = callback;
      flowRemaining = delay;
      resumeFlowTimer();
    };
    const beginParticle = (direction: "ingress" | "egress", index: number) => {
      const particle = svg.querySelector<SVGCircleElement>(
        `[data-flow-particle="${direction}"]`,
      );
      const animation =
        particle?.querySelector<SVGAnimationElement>("animateMotion");
      const motionPath = animation?.querySelector("mpath");
      if (!particle || !animation || !motionPath) return null;
      motionPath.setAttribute("href", `#auth-${direction}-${index}`);
      particle.classList.add("is-visible");
      animation.beginElement();
      return particle;
    };
    const runFlow = () => {
      const flowSources = Array.from(
        svg.querySelectorAll<SVGGElement>('[data-flow-node^="source-"]'),
      );
      const flowDestinations = Array.from(
        svg.querySelectorAll<SVGGElement>('[data-flow-node^="destination-"]'),
      );
      const hub = svg.querySelector<SVGGElement>("[data-flow-hub]");
      const count = Math.min(flowSources.length, flowDestinations.length);
      if (!hub || !count) return;

      const index = flowIndex % count;
      const source = flowSources[index];
      const destination = flowDestinations[index];
      const ingress = svg.querySelector<SVGUseElement>(
        `[data-flow-trace="ingress-${index}"]`,
      );
      const egress = svg.querySelector<SVGUseElement>(
        `[data-flow-trace="egress-${index}"]`,
      );
      if (!source || !destination || !ingress || !egress) return;

      source.classList.add("is-active");
      ingress.classList.add("is-active");
      const incomingParticle = beginParticle("ingress", index);
      scheduleFlowStep(() => {
        source.classList.remove("is-active");
        ingress.classList.remove("is-active");
        incomingParticle?.classList.remove("is-visible");
        hub.classList.add("is-active");
        egress.classList.add("is-active");
        const outgoingParticle = beginParticle("egress", index);
        scheduleFlowStep(() => {
          hub.classList.remove("is-active");
          egress.classList.remove("is-active");
          outgoingParticle?.classList.remove("is-visible");
          destination.classList.add("is-active");
          scheduleFlowStep(() => {
            destination.classList.remove("is-active");
            flowIndex = (index + 1) % count;
            scheduleFlowStep(runFlow, 650);
          }, 520);
        }, travelDuration);
      }, travelDuration);
    };
    const syncMotion = () => {
      const shouldPause = isMotionBlocked();
      svg.classList.toggle("auth-motion-paused", shouldPause);
      svg
        .closest(".auth-visual")
        ?.classList.toggle("auth-motion-paused", shouldPause);
      if (typeof svg.pauseAnimations === "function") {
        if (shouldPause) svg.pauseAnimations();
        else svg.unpauseAnimations();
      }
      if (shouldPause) pauseFlowTimer();
      else resumeFlowTimer();
      setReducedMotion(motionPreference.matches);
      setCompactViewport(compactViewportPreference.matches);
      setTabHidden(document.hidden);
    };
    const onVisibilityChange = () => syncMotion();
    syncMotionRef.current = syncMotion;
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (typeof motionPreference.addEventListener === "function") {
      motionPreference.addEventListener("change", syncMotion);
      compactViewportPreference.addEventListener("change", syncMotion);
    } else {
      motionPreference.addListener(syncMotion);
      compactViewportPreference.addListener(syncMotion);
    }

    scheduleFlowStep(runFlow, 620);
    syncMotion();

    return () => {
      if (flowTimer !== undefined) window.clearTimeout(flowTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (typeof motionPreference.removeEventListener === "function") {
        motionPreference.removeEventListener("change", syncMotion);
        compactViewportPreference.removeEventListener("change", syncMotion);
      } else {
        motionPreference.removeListener(syncMotion);
        compactViewportPreference.removeListener(syncMotion);
      }
      syncMotionRef.current = () => {};
    };
  }, []);

  const isMotionPaused =
    paused || reducedMotion || compactViewport || tabHidden;
  const motionLabel = reducedMotion
    ? "Motion reduced"
    : isMotionPaused
      ? "Play motion"
      : "Pause motion";

  function toggleMotion() {
    const nextPaused = !pausedRef.current;
    pausedRef.current = nextPaused;
    setPaused(nextPaused);
    persistMotionPreference(nextPaused);
    syncMotionRef.current();
  }

  return (
    <div className="auth-network">
      <div className="auth-network-toolbar">
        <span className="auth-security-badge">
          <span aria-hidden="true" />
          OIDC + PKCE Secured
        </span>
        <button
          aria-label={
            reducedMotion
              ? "Motion disabled by your reduced motion preference"
              : isMotionPaused
                ? "Resume motion"
                : "Pause motion"
          }
          aria-pressed={isMotionPaused}
          className="auth-motion-toggle"
          disabled={reducedMotion || compactViewport}
          onClick={toggleMotion}
          type="button"
        >
          {isMotionPaused ? (
            <Play aria-hidden="true" size={13} />
          ) : (
            <Pause aria-hidden="true" size={13} />
          )}
          {motionLabel}
        </button>
      </div>
      <svg
        aria-hidden="true"
        className="auth-network-svg"
        data-auth-network
        ref={svgRef}
        viewBox="0 0 800 480"
      >
        <defs>
          {sources.map((source, index) => (
            <path
              d={`M196 ${source.y + 8} C270 ${source.y + 8} 292 240 350 240`}
              id={`auth-ingress-${index}`}
              key={`ingress-${source.label}`}
              pathLength="100"
            />
          ))}
          {destinations.map((destination, index) => (
            <path
              d={`M450 240 C508 240 530 ${destination.y + 8} 606 ${destination.y + 8}`}
              id={`auth-egress-${index}`}
              key={`egress-${destination.label}`}
              pathLength="100"
            />
          ))}
        </defs>
        <g className="network-connectors">
          {sources.map((source, index) => (
            <use href={`#auth-ingress-${index}`} key={`line-${source.label}`} />
          ))}
          {destinations.map((destination, index) => (
            <use
              href={`#auth-egress-${index}`}
              key={`line-${destination.label}`}
            />
          ))}
        </g>
        <g aria-hidden="true" className="network-flow-traces">
          {sources.map((source, index) => (
            <use
              className="network-flow-trace"
              data-flow-trace={`ingress-${index}`}
              href={`#auth-ingress-${index}`}
              key={`ingress-trace-${source.label}`}
            />
          ))}
          {destinations.map((destination, index) => (
            <use
              className="network-flow-trace"
              data-flow-trace={`egress-${index}`}
              href={`#auth-egress-${index}`}
              key={`egress-trace-${destination.label}`}
            />
          ))}
        </g>
        <g className="network-particles">
          <circle
            className="network-flow-particle"
            data-flow-particle="ingress"
            r="2"
          >
            <animateMotion
              begin="indefinite"
              calcMode="linear"
              dur="3.8s"
              fill="freeze"
            >
              <mpath href="#auth-ingress-0" />
            </animateMotion>
          </circle>
          <circle
            className="network-flow-particle"
            data-flow-particle="egress"
            r="2"
          >
            <animateMotion
              begin="indefinite"
              calcMode="linear"
              dur="3.8s"
              fill="freeze"
            >
              <mpath href="#auth-egress-0" />
            </animateMotion>
          </circle>
        </g>
        <g className="network-sources">
          {sources.map((source, index) => (
            <g
              className="network-node"
              data-flow-node={`source-${index}`}
              key={source.label}
            >
              <rect
                className="network-node-surface"
                height="44"
                rx="6"
                width="44"
                x="152"
                y={source.y - 14}
              />
              <svg
                className="network-node-icon"
                height="24"
                viewBox="0 0 24 24"
                width="24"
                x="162"
                y={source.y - 4}
              >
                <path d={source.icon} />
              </svg>
              <text
                className="network-node-label"
                textAnchor="end"
                x="140"
                y={source.y + 13}
              >
                {source.label}
              </text>
            </g>
          ))}
        </g>
        <g className="network-destinations">
          {destinations.map((destination, index) => (
            <g
              className="network-node"
              data-flow-node={`destination-${index}`}
              key={destination.label}
            >
              <rect
                className="network-node-surface"
                height="44"
                rx="6"
                width="44"
                x="606"
                y={destination.y - 14}
              />
              <svg
                className="network-node-icon"
                height="24"
                viewBox="0 0 24 24"
                width="24"
                x="616"
                y={destination.y - 4}
              >
                <path d={destination.icon} />
              </svg>
              <text
                className="network-node-label"
                x="662"
                y={destination.y + 13}
              >
                {destination.label}
              </text>
            </g>
          ))}
        </g>
        <g className="network-hub" data-flow-hub>
          <circle className="network-orbit" cx="400" cy="240" r="130" />
          <path
            className="network-hub-ring"
            d="m400 135 91 53v104l-91 53-91-53V188z"
          />
          <path
            className="network-hub-ring network-hub-ring-inner"
            d="m400 160 70 40v80l-70 40-70-40v-80z"
          />
          <path
            className="network-hub-surface"
            d="m400 184 48 28v56l-48 28-48-28v-56z"
          />
          <svg
            className="network-hub-logo"
            height="60"
            viewBox="0 0 100 100"
            width="60"
            x="370"
            y="210"
          >
            <path
              d={BRAND.geometry.outer_path}
              fill="none"
              stroke="currentColor"
              strokeLinejoin="round"
              strokeWidth={BRAND.geometry.stroke_width}
            />
            <path d={BRAND.geometry.inner_path} fill="currentColor" />
          </svg>
        </g>
      </svg>
    </div>
  );
}
