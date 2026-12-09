<svg aria-hidden="true" class="core-network" data-auth-network viewBox="0 0 800 480">
  <defs>
    <path d="M196 84 C270 84 292 240 350 240" id="core-ingress-0" pathLength="100"/>
    <path d="M196 164 C270 164 292 240 350 240" id="core-ingress-1" pathLength="100"/>
    <path d="M196 244 C270 244 292 240 350 240" id="core-ingress-2" pathLength="100"/>
    <path d="M196 324 C270 324 292 240 350 240" id="core-ingress-3" pathLength="100"/>
    <path d="M196 404 C270 404 292 240 350 240" id="core-ingress-4" pathLength="100"/>
    <path d="M450 240 C508 240 530 84 606 84" id="core-egress-0" pathLength="100"/>
    <path d="M450 240 C508 240 530 164 606 164" id="core-egress-1" pathLength="100"/>
    <path d="M450 240 C508 240 530 244 606 244" id="core-egress-2" pathLength="100"/>
    <path d="M450 240 C508 240 530 324 606 324" id="core-egress-3" pathLength="100"/>
    <path d="M450 240 C508 240 530 404 606 404" id="core-egress-4" pathLength="100"/>
  </defs>

  <g class="core-connectors">
    <use href="#core-ingress-0"/><use href="#core-ingress-1"/><use href="#core-ingress-2"/><use href="#core-ingress-3"/><use href="#core-ingress-4"/>
    <use href="#core-egress-0"/><use href="#core-egress-1"/><use href="#core-egress-2"/><use href="#core-egress-3"/><use href="#core-egress-4"/>
  </g>
  <g aria-hidden="true" class="core-flow-traces">
    <use class="core-flow-trace" data-flow-trace="ingress-0" href="#core-ingress-0"/>
    <use class="core-flow-trace" data-flow-trace="ingress-1" href="#core-ingress-1"/>
    <use class="core-flow-trace" data-flow-trace="ingress-2" href="#core-ingress-2"/>
    <use class="core-flow-trace" data-flow-trace="ingress-3" href="#core-ingress-3"/>
    <use class="core-flow-trace" data-flow-trace="ingress-4" href="#core-ingress-4"/>
    <use class="core-flow-trace" data-flow-trace="egress-0" href="#core-egress-0"/>
    <use class="core-flow-trace" data-flow-trace="egress-1" href="#core-egress-1"/>
    <use class="core-flow-trace" data-flow-trace="egress-2" href="#core-egress-2"/>
    <use class="core-flow-trace" data-flow-trace="egress-3" href="#core-egress-3"/>
    <use class="core-flow-trace" data-flow-trace="egress-4" href="#core-egress-4"/>
  </g>
  <g class="core-particles">
    <circle class="core-flow-particle" data-flow-particle="ingress" r="2">
      <animateMotion begin="indefinite" calcMode="linear" dur="3.8s" fill="freeze">
        <mpath href="#core-ingress-0"/>
      </animateMotion>
    </circle>
    <circle class="core-flow-particle" data-flow-particle="egress" r="2">
      <animateMotion begin="indefinite" calcMode="linear" dur="3.8s" fill="freeze">
        <mpath href="#core-egress-0"/>
      </animateMotion>
    </circle>
  </g>
  <g class="core-nodes">
    <g class="core-node" data-flow-node="source-0"><text text-anchor="end" x="140" y="89">REST APIs</text><rect height="44" rx="6" width="44" x="152" y="62"/><svg height="24" viewBox="0 0 24 24" width="24" x="162" y="72"><path d="m8 8-4 4 4 4m8-8 4 4-4 4"/></svg></g>
    <g class="core-node" data-flow-node="source-1"><text text-anchor="end" x="140" y="169">Databases</text><rect height="44" rx="6" width="44" x="152" y="142"/><svg height="24" viewBox="0 0 24 24" width="24" x="162" y="152"><ellipse cx="12" cy="7" rx="8" ry="3"/><path d="M4 7v10c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5V7M4 12c0 2 3.6 3.5 8 3.5s8-1.5 8-3.5"/></svg></g>
    <g class="core-node" data-flow-node="source-2"><text text-anchor="end" x="140" y="249">Documents</text><rect height="44" rx="6" width="44" x="152" y="222"/><svg height="24" viewBox="0 0 24 24" width="24" x="162" y="232"><path d="M8 4h7l5 5v11H8zM15 4v5h5M11 13h6M11 16h6"/></svg></g>
    <g class="core-node" data-flow-node="source-3"><text text-anchor="end" x="140" y="329">Streams</text><rect height="44" rx="6" width="44" x="152" y="302"/><svg height="24" viewBox="0 0 24 24" width="24" x="162" y="312"><path d="M4 12h4l3-7 5 14 3-7h5"/></svg></g>
    <g class="core-node" data-flow-node="source-4"><text text-anchor="end" x="140" y="409">Cloud Apps</text><rect height="44" rx="6" width="44" x="152" y="382"/><svg height="24" viewBox="0 0 24 24" width="24" x="162" y="392"><path d="M7 18h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 9a4.5 4.5 0 0 0 0 9Z"/></svg></g>
    <g class="core-node" data-flow-node="destination-0"><rect height="44" rx="6" width="44" x="606" y="62"/><svg height="24" viewBox="0 0 24 24" width="24" x="616" y="72"><path d="M7 18h11a4 4 0 0 0 .4-8A6 6 0 0 0 7 9a4.5 4.5 0 0 0 0 9Z"/></svg><text x="662" y="89">Storage</text></g>
    <g class="core-node" data-flow-node="destination-1"><rect height="44" rx="6" width="44" x="606" y="142"/><svg height="24" viewBox="0 0 24 24" width="24" x="616" y="152"><path d="M5 6h14v4H5zM5 14h14v4H5zM9 8h.01M9 16h.01"/></svg><text x="662" y="169">Datasets</text></g>
    <g class="core-node" data-flow-node="destination-2"><rect height="44" rx="6" width="44" x="606" y="222"/><svg height="24" viewBox="0 0 24 24" width="24" x="616" y="232"><path d="M12 4 5 8v8l7 4 7-4V8l-7-4ZM5 8l7 4 7-4M12 12v8"/></svg><text x="662" y="249">Vector Index</text></g>
    <g class="core-node" data-flow-node="destination-3"><rect height="44" rx="6" width="44" x="606" y="302"/><svg height="24" viewBox="0 0 24 24" width="24" x="616" y="312"><path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H19v17H8.5A3.5 3.5 0 0 0 5 22zM5 5.5V22"/></svg><text x="662" y="329">Knowledge</text></g>
    <g class="core-node" data-flow-node="destination-4"><rect height="44" rx="6" width="44" x="606" y="382"/><svg height="24" viewBox="0 0 24 24" width="24" x="616" y="392"><path d="M12 3v3M5.6 5.6l2.1 2.1M3 12h3M5.6 18.4l2.1-2.1M12 18v3M18.4 18.4l-2.1-2.1M18 12h3M18.4 5.6l-2.1 2.1M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/></svg><text x="662" y="409">AI Systems</text></g>
  </g>
  <g class="core-hub" data-flow-hub>
    <circle class="core-network-orbit" cx="400" cy="240" r="130"/>
    <path class="core-hub-ring" d="m400 135 91 53v104l-91 53-91-53V188z"/>
    <path class="core-hub-ring core-hub-inner-ring" d="m400 160 70 40v80l-70 40-70-40v-80z"/>
    <path class="core-hub-surface" d="m400 184 48 28v56l-48 28-48-28v-56z"/>
    <@brandSymbol.icon className="core-hub-logo" solidClass="core-hub-logo-solid" height=60 width=60 x=370 y=210 />
  </g>
</svg>
