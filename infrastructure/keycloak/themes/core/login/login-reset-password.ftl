<#import "template.ftl" as layout>
<#import "field.ftl" as field>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('username'); section>
    <#if section = "header">
        Reset password
    <#elseif section = "form">
        <p class="core-auth-description">Enter your workspace email to receive recovery instructions.</p>
        <form id="kc-reset-password-form" class="${properties.kcFormClass!}" action="${url.loginAction}" method="post">
            <#assign label>
                <#if realm.loginWithEmailAllowed && !realm.registrationEmailAsUsername>Email address or username
                <#elseif realm.loginWithEmailAllowed>Work email address
                <#else>${msg("username")}</#if>
            </#assign>
            <@field.input name="username" label=label value=auth.attemptedUsername!'' autofocus=true autocomplete="username" required=true />
            <div class="${properties.kcFormGroupClass!} ${properties.kcFormActionsClass!}">
                <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" id="kc-login" name="login" type="submit">
                    <span data-submit-label>Send recovery link</span>
                    <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                        <path d="M5 12h14m-6-6 6 6-6 6"/>
                    </svg>
                </button>
            </div>
            <div class="core-auth-inline-footer core-reset-footer">
                <a href="${url.loginUrl}">← Back to sign in</a>
            </div>
        </form>
    </#if>
</@layout.registrationLayout>
