<#import "template.ftl" as layout>
<#import "field.ftl" as field>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('password','password-confirm'); section>
    <#if section = "header">
        Set new password
    <#elseif section = "form">
        <p class="core-auth-description">Use at least 12 characters with an uppercase letter, a lowercase letter, and a digit.</p>
        <form id="kc-passwd-update-form" class="${properties.kcFormClass!}" action="${url.loginAction}" method="post">
            <@field.password name="password-new" required=true label=msg("passwordNew") autofocus=true autocomplete="new-password" />
            <@field.password name="password-confirm" required=true label=msg("passwordConfirm") autocomplete="new-password" />
            <div class="${properties.kcFormGroupClass!} ${properties.kcFormActionsClass!}">
                <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit">
                    <span data-submit-label>Update password</span>
                    <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                        <path d="M5 12h14m-6-6 6 6-6 6"/>
                    </svg>
                </button>
            </div>
        </form>
    </#if>
</@layout.registrationLayout>
