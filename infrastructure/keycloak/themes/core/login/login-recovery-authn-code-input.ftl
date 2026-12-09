<#import "template.ftl" as layout>
<#import "field.ftl" as field>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('recoveryCodeInput'); section>
    <#if section = "header">
        Recovery code
    <#elseif section = "form">
        <p class="core-auth-description">Enter the next code from your saved recovery codes.</p>
        <form id="kc-recovery-code-login-form" action="${url.loginAction}" method="post">
            <@field.input name="recoveryCodeInput" label=msg("auth-recovery-code-prompt", recoveryAuthnCodesInputBean.codeNumber?c) autofocus=true autocomplete="off" required=true />
            <div class="${properties.kcFormGroupClass!} ${properties.kcFormActionsClass!}">
                <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit">
                    Continue
                    <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                        <path d="M5 12h14m-6-6 6 6-6 6"/>
                    </svg>
                </button>
            </div>
        </form>
    </#if>
</@layout.registrationLayout>
