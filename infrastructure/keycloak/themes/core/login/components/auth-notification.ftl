<#macro render providerMessage>
  <#if providerMessage?has_content>
    <#assign notificationType="info">
    <#if providerMessage.type?? && providerMessage.type = "success">
      <#assign notificationType="success">
    <#elseif providerMessage.type?? && providerMessage.type = "warning">
      <#assign notificationType="warning">
    <#elseif providerMessage.type?? && providerMessage.type = "error">
      <#assign notificationType="error">
    </#if>
    <#assign notificationTitle=msg("authNoticeInfo")>
    <#if notificationType = "success">
      <#assign notificationTitle=msg("authNoticeSuccess")>
    <#elseif notificationType = "warning">
      <#assign notificationTitle=msg("authNoticeWarning")>
    <#elseif notificationType = "error">
      <#assign notificationTitle=msg("authNoticeError")>
    </#if>
    <div class="core-auth-notice core-notice-${(notificationType = 'error')?then('error', notificationType)}"
         data-event-code="KEYCLOAK_MESSAGE_${notificationType?upper_case}"
         data-notification-type="${notificationType}"
         role="${(notificationType = 'error')?then('alert', 'status')}"
         aria-live="${(notificationType = 'error')?then('assertive', 'polite')}"
         aria-atomic="true">
      <span class="core-notice-mark" aria-hidden="true">
           <#if notificationType = "success">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="m8 12 2.5 2.5L16 9"></path></svg>
           <#elseif notificationType = "warning">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.8 19h18.4L12 3Z"></path><path d="M12 9v4m0 3h.01"></path></svg>
           <#elseif notificationType = "error">
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6m0-6-6 6"></path></svg>
           <#else>
             <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"></circle><path d="M12 11v5m0-8h.01"></path></svg>
           </#if>
      </span>
      <span class="core-notice-copy">
        <strong>${notificationTitle}</strong>
        <span<#if notificationType = "error"> id="kc-auth-notice-message"</#if>>${kcSanitize(providerMessage.summary)?no_esc}</span>
      </span>
      <button aria-label="${msg("authNoticeDismiss")}" class="core-notice-dismiss" data-dismiss-notice type="button">×</button>
    </div>
  </#if>
</#macro>
