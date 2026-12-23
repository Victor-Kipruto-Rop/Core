<#import "template.ftl" as layout>
<@layout.registrationLayout displayInfo=false; section>
    <#if section = "header">
        ${msg("loginChooseAuthenticator")}
    <#elseif section = "form">
        <p class="core-auth-description">Choose an available verification method to continue signing in.</p>
        <form id="kc-select-credential-form" action="${url.loginAction}" method="post">
            <#list auth.authenticationSelections as authenticationSelection>
                <button class="core-secondary-action" type="submit" name="authenticationExecution" value="${authenticationSelection.authExecId}" aria-describedby="core-auth-method-${authenticationSelection?index}">
                    ${msg(authenticationSelection.displayName)}
                </button>
                <p class="core-auth-description" id="core-auth-method-${authenticationSelection?index}">
                    ${msg(authenticationSelection.helpText)}
                </p>
            </#list>
        </form>
    </#if>
</@layout.registrationLayout>
