<#import "field.ftl" as field>
<#import "components/auth-notification.ftl" as authNotification>
<#import "components/brand-copy.ftl" as brand>
<#import "components/brand-symbol.ftl" as brandSymbol>
<#macro username>
  <#assign label>
    <#if !realm.loginWithEmailAllowed>${msg("username")}<#elseif !realm.registrationEmailAsUsername>${msg("usernameOrEmail")}<#else>${msg("email")}</#if>
  </#assign>
  <@field.group name="username" label=label>
    <div class="${properties.kcInputGroup}">
      <div class="${properties.kcInputGroupItemClass} ${properties.kcFill}">
        <span class="${properties.kcInputClass} ${properties.kcFormReadOnlyClass}">
          <input id="kc-attempted-username" aria-label="${label}" value="${auth.attemptedUsername}" readonly>
        </span>
      </div>
      <div class="${properties.kcInputGroupItemClass}">
        <button id="reset-login" class="${properties.kcFormPasswordVisibilityButtonClass}" type="button"
                aria-label="${msg("restartLoginTooltip")}" onclick="location.href='${url.loginRestartFlowUrl}'">
          <span aria-hidden="true">↺</span>
        </button>
      </div>
    </div>
  </@field.group>
</#macro>

<#macro registrationLayout bodyClass="" displayInfo=false displayMessage=true displayRequiredFields=false displayTitle=true>
<!DOCTYPE html>
<html class="${properties.kcHtmlClass!}" lang="${lang}"<#if realm.internationalizationEnabled> dir="${(locale.rtl)?then('rtl','ltr')}"</#if>>
<head>
  <meta charset="utf-8">
  <meta name="robots" content="noindex, nofollow">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${msg("loginTitle",(realm.displayName!''))}</title>
  <link rel="icon" href="${url.resourcesPath}/img/favicon.svg">
  <script>
    (() => {
      let preference = "dark";
      let motionPreference = "playing";
      try {
        const cookieTheme = document.cookie.match(/(?:^|; )core-theme=(dark|light|system)(?:;|$)/)?.[1];
        preference = cookieTheme || localStorage.getItem("core-auth-theme") || "dark";
        const cookieMotion = document.cookie.match(/(?:^|; )core-auth-motion=(paused|playing)(?:;|$)/)?.[1];
        motionPreference = cookieMotion || localStorage.getItem("core-auth-motion") || "playing";
      } catch {
        const cookieMotion = document.cookie.match(/(?:^|; )core-auth-motion=(paused|playing)(?:;|$)/)?.[1];
        motionPreference = cookieMotion || "playing";
      }
      const resolved = preference === "system"
        ? (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark")
        : preference;
      document.documentElement.dataset.themePreference = preference;
      document.documentElement.dataset.motionPreference = motionPreference;
      document.documentElement.classList.add(resolved);
    })();
  </script>
  <#if properties.stylesCommon?has_content>
    <#list properties.stylesCommon?split(' ') as style>
      <link href="${url.resourcesCommonPath}/${style}" rel="stylesheet">
    </#list>
  </#if>
  <#if properties.styles?has_content>
    <#list properties.styles?split(' ') as style>
      <link href="${url.resourcesPath}/${style}" rel="stylesheet">
    </#list>
  </#if>
  <#if properties.scripts?has_content>
    <#list properties.scripts?split(' ') as script>
      <script src="${url.resourcesPath}/${script}" defer></script>
    </#list>
  </#if>
  <script type="module" src="${url.resourcesPath}/js/passwordVisibility.js"></script>
  <script type="module">
    import { startSessionPolling } from "${url.resourcesPath}/js/authChecker.js";
    startSessionPolling("${url.ssoLoginInOtherTabsUrl?no_esc}");
  </script>
  <#if authenticationSession??>
    <script type="module">
      import { checkAuthSession } from "${url.resourcesPath}/js/authChecker.js";
      checkAuthSession("${authenticationSession.authSessionIdHash}");
    </script>
  </#if>
</head>
<body class="core-auth-body ${bodyClass}">
  <a class="core-skip-link" href="#kc-content">Skip to authentication content</a>
  <div class="core-auth-shell">
    <section class="core-auth-panel">
      <header class="core-auth-header">
        <a class="core-brand" href="${url.loginUrl}" aria-label="${brand.name}">
          <@brandSymbol.icon className="core-brand-mark" solidClass="core-brand-solid" />
          <span>${brand.name}</span>
        </a>
        <button class="core-theme-toggle" data-theme-toggle data-theme-preference="dark" type="button" aria-label="Current theme: dark. Activate to use light theme.">
          <span aria-hidden="true" class="core-theme-track">
            <svg class="core-theme-moon" viewBox="0 0 24 24">
              <path d="M20.2 15.4A8.3 8.3 0 0 1 8.6 3.8 8.5 8.5 0 1 0 20.2 15.4Z"/>
            </svg>
            <svg class="core-theme-sun" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="4"/>
              <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>
            </svg>
            <svg class="core-theme-system" viewBox="0 0 24 24">
              <rect x="3" y="4" width="18" height="14" rx="2"/>
              <path d="M8 22h8m-4-4v4"/>
            </svg>
          </span>
        </button>
      </header>

      <main class="core-auth-main" id="kc-content" tabindex="-1">
        <div class="core-auth-content">
          <#if displayTitle>
            <h1 class="core-auth-title" id="kc-page-title"><#nested "header"></h1>
          </#if>
          <#if realm.internationalizationEnabled && locale.supported?size gt 1>
            <label class="core-language-control">
              <span class="sr-only">${msg("languages")}</span>
              <select aria-label="${msg("languages")}" onchange="if (this.value) window.location.href=this.value">
                <#list locale.supported?sort_by("label") as language>
                  <option value="${language.url}" ${(language.languageTag == locale.currentLanguageTag)?then('selected','')}>${language.label}</option>
                </#list>
              </select>
            </label>
          </#if>
          <div class="core-auth-body-content">
            <#if !(auth?has_content && auth.showUsername() && !auth.showResetCredentials())>
              <#if displayRequiredFields>
                <p class="core-required-note"><span aria-hidden="true">*</span> ${msg("requiredFields")}</p>
              </#if>
            <#else>
              <#nested "show-username">
              <@username />
            </#if>

            <#if displayMessage && message?has_content && (message.type != 'warning' || !isAppInitiatedAction??)>
              <@authNotification.render providerMessage=message />
            </#if>

            <#nested "form">
            <#if auth?has_content && auth.showTryAnotherWayLink()>
              <form action="${url.loginAction}" method="post" novalidate>
                <input type="hidden" name="tryAnotherWay" value="on">
                <button class="core-secondary-action" type="submit">${kcSanitize(msg("doTryAnotherWay"))?no_esc}</button>
              </form>
            </#if>
            <div class="core-auth-social"><#nested "socialProviders"></div>
            <#if displayInfo>
              <div class="core-auth-info"><#nested "info"></div>
            </#if>
          </div>
        </div>
      </main>

      <footer class="core-auth-footer">
        <span>© ${.now?string("yyyy")} ${brand.name}</span>
        <nav aria-label="Legal" class="core-auth-footer-links">
          <#if client?? && client.baseUrl?has_content>
            <a href="${client.baseUrl?remove_ending("/")}/privacy" rel="noopener noreferrer" target="_blank">Privacy</a>
            <a href="${client.baseUrl?remove_ending("/")}/terms" rel="noopener noreferrer" target="_blank">Terms</a>
          <#else>
            <span>Privacy</span>
            <span>Terms</span>
          </#if>
        </nav>
      </footer>
    </section>

    <aside class="core-auth-visual" aria-label="${brand.name} architecture">
      <div class="core-network-toolbar">
        <span class="core-security-badge">
          <span aria-hidden="true"></span>
          OIDC + PKCE Secured
        </span>
        <button aria-pressed="false" class="core-motion-toggle" data-motion-toggle type="button">
          <span aria-hidden="true" data-motion-icon>Ⅱ</span>
          <span data-motion-label>Pause motion</span>
        </button>
      </div>
      <div class="core-network-wrap">
        <#include "components/data-network.ftl">
      </div>
      <div class="core-visual-copy">
        <p class="core-visual-eyebrow">${brand.name?upper_case} · ${brand.descriptor?upper_case}</p>
        <h2>${brand.motto}</h2>
        <p>${brand.marketingMessage}</p>
      </div>
    </aside>
  </div>
</body>
</html>
</#macro>
