<#import "template.ftl" as layout>
<@layout.emailLayout>
  <h1>${eventTitle?esc}</h1>
  <p>We detected a security-related change to your Core account.</p>
  <p><strong>Time:</strong> ${eventTime?esc} (UTC)</p>
  <p><strong>Network address:</strong> ${ipAddress?esc}</p>
  <p>If you did not make this change, sign in and review your account security settings.</p>
</@layout.emailLayout>
