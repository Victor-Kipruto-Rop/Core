<#import "template.ftl" as layout>
<#import "components/auth-notification.ftl" as authNotification>
<@layout.registrationLayout displayMessage=false; section>
    <#if section = "header">
        Account information
    <#elseif section = "form">
        <#if message?has_content>
            <@authNotification.render providerMessage=message />
        <#else>
            <p class="core-auth-description">Authentication has been updated.</p>
        </#if>
        <#if pageRedirectUri?has_content>
            <a class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" href="${pageRedirectUri}">
                Continue
            </a>
        <#elseif actionUri?has_content>
            <a class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" href="${actionUri}">
                Continue
            </a>
        <#elseif url?has_content && url.loginRestartFlowUrl?has_content>
            <a class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" href="${url.loginUrl}">
                Back to sign in
            </a>
        </#if>
    </#if>
</@layout.registrationLayout>
