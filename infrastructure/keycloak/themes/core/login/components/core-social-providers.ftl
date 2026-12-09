<#-- Keycloak supplies only enabled identity providers to this list. -->
<#macro show social>
  <#assign coreProviders = []>
  <#list ["google", "github"] as alias>
    <#list social.providers?filter(provider -> provider.alias == alias) as provider>
      <#assign coreProviders = coreProviders + [provider]>
    </#list>
  </#list>
  <#if coreProviders?has_content>
    <div id="kc-social-providers">
      <div class="pf-v5-c-login__main-footer-band">
        <span class="pf-v5-c-login__main-footer-band-item">or continue with</span>
      </div>
      <ul>
        <#list coreProviders as provider>
          <li>
            <a id="social-${provider.alias}" class="pf-v5-c-login__main-footer-links-item-link" href="${provider.loginUrl}">
              ${provider.alias?cap_first}
            </a>
          </li>
        </#list>
      </ul>
    </div>
  </#if>
</#macro>
