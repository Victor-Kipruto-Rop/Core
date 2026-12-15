<#import "template.ftl" as layout>
<#import "components/auth-error.ftl" as authError>
<#assign restartHref=(properties.coreDashboardBaseUrl!'')?remove_ending("/") + "/api/auth/login?returnTo=%2F">
<#if client?? && client.baseUrl?has_content>
    <#assign restartHref=client.baseUrl?remove_ending("/") + "/api/auth/login?returnTo=%2F">
</#if>
<@layout.registrationLayout displayTitle=false displayMessage=false; section>
    <#if section = "form">
        <#assign summary=(message.summary!'')?lower_case>
        <#if summary?contains("restart login cookie")>
            <@authError.page
                heading=msg("authRestartHeading")
                description=msg("authRestartDescription")
                primaryLabel=msg("authRestartAction")
                primaryHref=restartHref
                icon="cookie"
                guidance=msg("authRestartCookieGuidance")
                secondaryLabel=msg("authRecoveryAction")
                secondaryHref=url.loginResetCredentialsUrl />
        <#elseif summary?contains("action expired")
            || summary?contains("invalid action token")
            || summary?contains("invalid code")
            || summary?contains("invalid token")>
            <@authError.page
                heading=msg("authRecoveryInvalidHeading")
                description=msg("authRecoveryInvalidDescription")
                primaryLabel=msg("authErrorAction")
                primaryHref=restartHref
                icon="clock"
                guidance=msg("authRecoveryInvalidGuidance")
                secondaryLabel=msg("authRecoveryAction")
                secondaryHref=url.loginResetCredentialsUrl />
        <#else>
            <@authError.page
                heading=msg("authErrorHeading")
                description=msg("authErrorDescription")
                primaryLabel=msg("authErrorAction")
                primaryHref=restartHref
                icon="alert"
                guidance=msg("authErrorGuidance")
                secondaryLabel=msg("authRecoveryAction")
                secondaryHref=url.loginResetCredentialsUrl />
        </#if>
    </#if>
</@layout.registrationLayout>
