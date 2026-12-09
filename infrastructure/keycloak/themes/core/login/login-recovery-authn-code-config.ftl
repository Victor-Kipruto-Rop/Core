<#import "template.ftl" as layout>
<#import "password-commons.ftl" as passwordCommons>
<@layout.registrationLayout; section>
    <#if section = "header">
        Save your recovery codes
    <#elseif section = "form">
        <p class="core-auth-description">Store these codes somewhere safe. Each code can be used once if your authenticator is unavailable.</p>
        <div class="core-recovery-warning" role="note">Anyone with these codes can sign in to your account. Keep them private.</div>

        <ol id="kc-recovery-codes-list" class="core-recovery-list" aria-label="Recovery codes">
            <#list recoveryAuthnCodesConfigBean.generatedRecoveryAuthnCodesList as code>
                <li><code>${code[0..3]}-${code[4..7]}-${code[8..]}</code></li>
            </#list>
        </ol>

        <div class="core-recovery-actions" aria-label="Save recovery codes">
            <button id="copyRecoveryCodes" type="button">Copy codes</button>
            <button id="downloadRecoveryCodes" type="button">Download codes</button>
            <button id="printRecoveryCodes" type="button">Print codes</button>
        </div>
        <p id="core-recovery-action-status" class="core-recovery-status" role="status" aria-live="polite"></p>

        <form id="kc-recovery-codes-settings-form" class="core-recovery-form" action="${url.loginAction}" method="post">
            <input type="hidden" name="generatedRecoveryAuthnCodes" value="${recoveryAuthnCodesConfigBean.generatedRecoveryAuthnCodesAsString}" />
            <input type="hidden" name="generatedAt" value="${recoveryAuthnCodesConfigBean.generatedAt?c}" />
            <input type="hidden" name="userLabel" value="${msg('recovery-codes-label-default')}" />
            <@passwordCommons.logoutOtherSessions/>
            <label class="core-recovery-confirm">
                <input id="kcRecoveryCodesConfirmationCheck" name="kcRecoveryCodesConfirmationCheck" type="checkbox" required />
                <span>${msg("recovery-codes-confirmation-message")}</span>
            </label>
            <button id="saveRecoveryAuthnCodesBtn" class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit">Complete setup</button>
            <#if isAppInitiatedAction??>
                <button id="cancelRecoveryAuthnCodesBtn" class="core-secondary-action" name="cancel-aia" type="submit" value="true" formnovalidate>Cancel</button>
            </#if>
        </form>

        <script>
            (() => {
                const status = document.getElementById("core-recovery-action-status");
                const codes = () => Array.from(document.querySelectorAll("#kc-recovery-codes-list li"), (item) => item.textContent.trim()).join("\n");
                document.getElementById("copyRecoveryCodes").addEventListener("click", async () => {
                    try {
                        await navigator.clipboard.writeText(codes());
                        status.textContent = "Recovery codes copied.";
                    } catch {
                        status.textContent = "Copy failed. Select the codes and copy them manually.";
                    }
                });
                document.getElementById("downloadRecoveryCodes").addEventListener("click", () => {
                    const url = URL.createObjectURL(new Blob([codes() + "\n"], {type: "text/plain"}));
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = "core-recovery-codes.txt";
                    link.click();
                    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                    status.textContent = "Recovery codes downloaded.";
                });
                document.getElementById("printRecoveryCodes").addEventListener("click", () => window.print());
            })();
        </script>
    </#if>
</@layout.registrationLayout>
