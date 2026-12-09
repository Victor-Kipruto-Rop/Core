# Phase 03 social federation

```mermaid
flowchart TD
  Auth[Authentication page] --> Choice{Choose provider}
  Choice --> Google[Continue with Google]
  Choice --> GitHub[Continue with GitHub]
  Google --> ConsentG[Google authorization and consent]
  GitHub --> ConsentH[GitHub authorization and consent]
  ConsentG --> ResponseG[Provider response]
  ConsentH --> ResponseH[Provider response]
  ResponseG --> BrokerG[Keycloak Google identity broker]
  ResponseH --> BrokerH[Keycloak GitHub identity broker]
  BrokerG --> ExistsG{Federated identity exists?}
  BrokerH --> ExistsH{Federated identity exists?}
  ExistsG -->|yes| LinkG[Load linked identity]
  ExistsG -->|no| CoreG{Existing Core account?}
  ExistsH -->|yes| LinkH[Load linked identity]
  ExistsH -->|no| CoreH{Existing Core account?}
  CoreG -->|yes| VerifyG[Secure email verification for account linking]
  CoreG -->|no| CreateG[Create federated identity and complete profile]
  CoreH -->|yes| VerifyH[Secure email verification for account linking]
  CoreH -->|no| CreateH[Create federated identity and complete profile]
  VerifyG --> LinkG
  VerifyH --> LinkH
  CreateG --> TermsG[Verify email and accept required terms]
  CreateH --> TermsH[Verify email and accept required terms]
  TermsG --> ActionsG[Check required actions]
  TermsH --> ActionsH[Check required actions]
  ActionsG --> MFA[MFA policy satisfied]
  ActionsH --> MFA
  LinkG --> MFA
  LinkH --> MFA
  MFA --> Callback[OIDC callback]
  Callback --> Session[Secure session]
  Session --> Workspace[Resolve workspace membership]
  Workspace --> Dashboard[Core Dashboard]
```
