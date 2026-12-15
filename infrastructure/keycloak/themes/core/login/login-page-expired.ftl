<#import "template.ftl" as layout>
<#import "components/auth-error.ftl" as authError>
<#assign restartHref=(properties.coreDashboardBaseUrl!'')?remove_ending("/") + "/api/auth/login?returnTo=%2F">
<#if client?? && client.baseUrl?has_content>
    <#assign restartHref=client.baseUrl?remove_ending("/") + "/api/auth/login?returnTo=%2F">
</#if>
<@layout.registrationLayout displayTitle=false displayMessage=false; section>
    <#if section = "form">
        <@authError.page
            heading=msg("authExpiredHeading")
            description=msg("authExpiredDescription")
            primaryLabel=msg("authExpiredAction")
            primaryHref=restartHref
            icon="clock"
            secondaryLabel=msg("authRecoveryAction")
            secondaryHref=url.loginResetCredentialsUrl />
    </#if>
</@layout.registrationLayout>
