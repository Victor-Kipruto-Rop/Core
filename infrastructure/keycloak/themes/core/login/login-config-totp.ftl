<#import "template.ftl" as layout>
<#import "field.ftl" as field>
<@layout.registrationLayout displayMessage=!messagesPerField.existsError('totp','userLabel'); section>
    <#if section = "header">
        Set up MFA
    <#elseif section = "form">
        <p class="core-auth-description">Add Core to your authenticator app, then enter the verification code.</p>
        <#if totp??>
            <#if mode?? && mode == 'manual'>
                <p>Enter this setup key in your authenticator app:</p>
                <p><code id="kc-totp-secret-key">${totp.totpSecretEncoded}</code></p>
                <a id="mode-barcode" href="${totp.qrUrl}">Scan a QR code instead</a>
            <#else>
                <img class="core-totp-qr" alt="Authenticator setup QR code" src="data:image/png;base64,${totp.totpSecretQrCode}">
                <a id="mode-manual" href="${totp.manualUrl}">Use a setup key instead</a>
            </#if>
        </#if>
        <form id="kc-totp-settings-form" action="${url.loginAction}" method="post">
            <#if totp?? && totp.totpSecret??>
                <input name="totpSecret" type="hidden" value="${totp.totpSecret}">
            </#if>
            <#if mode??><input name="mode" type="hidden" value="${mode}"></#if>
            <#assign totpError=kcSanitize(messagesPerField.getFirstError('totp'))?no_esc>
            <@field.group name="totp" label="Authenticator code" error=totpError required=true>
                <span class="${properties.kcInputClass!} <#if totpError?has_content>${properties.kcError!}</#if>">
                    <input id="totp" name="totp" type="text" autofocus autocomplete="one-time-code" inputmode="numeric" maxlength="6" pattern="[0-9]*" placeholder="Enter authenticator code" required aria-invalid="<#if totpError?has_content>true<#else>false</#if>" <#if totpError?has_content>aria-describedby="input-error-totp"</#if>>
                </span>
            </@field.group>
            <@field.input name="userLabel" label="Device name" error=kcSanitize(messagesPerField.getFirstError('userLabel'))?no_esc autocomplete="off" />
            <div class="${properties.kcFormGroupClass!} ${properties.kcFormActionsClass!}">
                <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit">
                    Complete setup
                    <svg aria-hidden="true" class="core-button-arrow" viewBox="0 0 24 24">
                        <path d="M5 12h14m-6-6 6 6-6 6"/>
                    </svg>
                </button>
            </div>
        </form>
    </#if>
</@layout.registrationLayout>
