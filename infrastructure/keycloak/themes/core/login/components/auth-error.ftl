<#macro page heading description primaryLabel primaryHref icon="alert" guidance="" secondaryLabel="" secondaryHref="">
    <section class="core-auth-error" aria-labelledby="kc-page-title">
        <span class="core-auth-error-icon" aria-hidden="true">
            <#if icon == "cookie">
                <svg viewBox="0 0 24 24">
                    <path d="M12 3a3 3 0 0 0 4 4 3 3 0 0 0 4 4 8 8 0 1 1-8-8Z"/>
                    <path d="M8.5 12.5h.01M12 16h.01M7 8h.01"/>
                </svg>
            <#elseif icon == "clock">
                <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9"/>
                    <path d="M12 7v5l3 2"/>
                </svg>
            <#elseif icon == "unavailable">
                <svg viewBox="0 0 24 24">
                    <path d="M20 16.2A4.8 4.8 0 0 0 18 7h-1.3A7 7 0 0 0 4 9.5a4.5 4.5 0 0 0 .5 8.9H20"/>
                    <path d="m9 10 6 6m0-6-6 6"/>
                </svg>
            <#else>
                <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9"/>
                    <path d="M12 8v4m0 4h.01"/>
                </svg>
            </#if>
        </span>
        <h1 class="core-auth-error-heading" id="kc-page-title">${heading}</h1>
        <p class="core-auth-error-description">${description}</p>
        <#if primaryHref?has_content>
            <a class="auth-primary-button" data-auth-restart href="${primaryHref}">
                <span data-loading-label="${msg("authRestarting")}" data-recovery-label>${primaryLabel}</span>
                <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                    <path d="M5 12h14m-6-6 6 6-6 6"/>
                </svg>
            </a>
        <#else>
            <p class="core-auth-error-guidance">
                <#if guidance?has_content>${guidance}<#else>${msg("authErrorGuidance")}</#if>
            </p>
        </#if>
        <#if secondaryLabel?has_content && secondaryHref?has_content>
            <a class="core-secondary-action core-auth-error-secondary" href="${secondaryHref}">${secondaryLabel}</a>
        </#if>
        <#if primaryHref?has_content && guidance?has_content>
            <p class="core-auth-error-guidance">${guidance}</p>
        </#if>
    </section>
</#macro>
