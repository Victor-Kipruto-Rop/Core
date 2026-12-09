<#import "template.ftl" as layout>
<#assign totpError=kcSanitize(messagesPerField.getFirstError('totp'))?no_esc>
<@layout.registrationLayout displayMessage=!totpError?has_content; section>
    <#assign otpInvalid = totpError?has_content>
    <#if section = "header">
        Verify your identity
    <#elseif section = "form">
        <p class="core-auth-description">Enter a six-digit code from your authenticator app. You can paste the code. If you cannot use your authenticator, choose “Try another way” to use a saved recovery code. If you have lost both, contact your organization’s verified support channel.</p>
        <form id="kc-otp-login-form" action="${url.loginAction}" method="post">
            <fieldset class="core-otp-field" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>">
                <legend>One-time verification code</legend>
                <div class="core-otp-inputs" data-otp-inputs>
                    <input aria-label="Verification digit 1" autocomplete="one-time-code" inputmode="numeric" maxlength="6" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                    <input aria-label="Verification digit 2" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                    <input aria-label="Verification digit 3" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                    <input aria-label="Verification digit 4" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                    <input aria-label="Verification digit 5" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                    <input aria-label="Verification digit 6" inputmode="numeric" maxlength="1" pattern="[0-9]*" data-otp-digit aria-invalid="${otpInvalid?string('true','false')}" aria-describedby="kc-otp-hint<#if otpInvalid> input-error-totp</#if>" required>
                </div>
                <input id="otp" name="otp" type="hidden" required>
                <span id="kc-otp-hint" class="sr-only">Enter or paste the six-digit code from your authenticator app.</span>
            </fieldset>
            <#if otpInvalid>
                <p id="input-error-totp" class="core-otp-error" role="alert">${totpError}</p>
            </#if>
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
