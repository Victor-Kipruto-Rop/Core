<#import "template.ftl" as layout>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('totp'); section>
    <#if section = "header">
        Verify your identity
    <#elseif section = "form">
        <p class="core-auth-description">Enter the verification code from your authenticator app.</p>
        <form id="kc-otp-login-form" action="${url.loginAction}" method="post">
            <fieldset class="core-otp-field">
                <legend>One-time verification code</legend>
                <div class="core-otp-inputs" data-otp-inputs>
                    <input aria-label="Verification digit 1" autocomplete="one-time-code" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                    <input aria-label="Verification digit 2" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                    <input aria-label="Verification digit 3" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                    <input aria-label="Verification digit 4" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                    <input aria-label="Verification digit 5" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                    <input aria-label="Verification digit 6" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit required>
                </div>
                <input id="otp" name="otp" type="hidden" required>
            </fieldset>
            <div class="${properties.kcFormGroupClass!} ${properties.kcFormActionsClass!}">
                <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit">
                    Verify
                    <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                        <path d="M5 12h14m-6-6 6 6-6 6"/>
                    </svg>
                </button>
            </div>
            <#if url.loginRestartFlowUrl??>
                <div class="core-auth-inline-footer core-otp-footer">
                    <a href="${url.loginRestartFlowUrl}">Use a different account</a>
                </div>
            </#if>
        </form>
    </#if>
</@layout.registrationLayout>
