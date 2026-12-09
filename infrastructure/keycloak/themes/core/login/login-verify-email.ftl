<#import "template.ftl" as layout>
<@layout.registrationLayout displayInfo=true; section>
    <#if section = "header">
        Verify your email
    <#elseif section = "form">
        <p class="core-auth-description">Check your inbox and follow the verification link to continue.</p>
        <form action="${url.loginAction}" method="post">
            <button class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!} ${properties.kcButtonBlockClass!}" type="submit" name="resend">
                Send a new verification email
            </button>
        </form>
    <#elseif section = "info">
        <div class="core-auth-inline-footer">
            <a href="${url.loginUrl}">← Back to sign in</a>
        </div>
    </#if>
</@layout.registrationLayout>
