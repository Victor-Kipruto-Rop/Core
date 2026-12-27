# Workspace AI provider setup

Core uses a single workspace-selected text model for RAG answering and streamed answers.
It does not access an individual's Claude, Gemini or ChatGPT consumer session. The provider
bills API inference independently of any Core service charges. It does not pay Core fees.

## Staging enablement

1. Confirm the workspace credential vault can encrypt and decrypt individual credential versions.
2. Set `RAG_LLM_EXTERNAL_AUTHORIZED=true` for this deployment to allow authorized provider calls.
   This defaults to false. AI setup is optional for all owners and invitees, and
   workspaces can use non-AI features without it. New workspaces always require
   a workspace-owned, verified model before they can generate AI answers.
   Existing legacy workspaces retain their existing generation configuration until they connect a model.
3. Use the owner's onboarding screen to select Claude Console API, Gemini API (Google Cloud
   project), or OpenAI Platform API. Use a credential scoped to a staging project.
   Use the standalone workspace wizard after verified sign-in, or open Settings → Manage AI provider if the workspace is already active.
4. Discover eligible text-model candidates from the provider’s first catalog page. A catalog result only establishes visibility,
   not that generation is usable. Choose a model and explicitly authorize one short synthetic
   inference request, which can incur a charge or use provider credits. The test sends a
   fixed non-sensitive sentence, not workspace data. Successful streamed output verifies that
   this key can generate text with this model at the time of the test, not future quota.
5. Complete the rest of onboarding. Generate a RAG answer only on sources independently
   marked for external LLM processing; workspace connection does not grant egress permission
   to any source. Confirm use in the selected provider's project dashboard.
6. Revoke keys in the provider portal if compromised. Supplying a new key through the setup
   endpoint requires a new verification and disables the former Core credential. A revoked or
   erroring key must never trigger fallback to Core's deployment-wide generation settings.
   Model comparison stays unavailable when only one workspace model has been verified.
   Embeddings follow the separate existing knowledge-base model configuration.

## Provider-billed usage, not enabled here

- [Sign in with ChatGPT](https://developers.openai.com/siwc/quickstart) can include optional
  ChatGPT plan usage only for eligible participating apps and users; the
  [official guide](https://developers.openai.com/siwc/token-sharing-open-source) directs paid or
  remotely hosted apps to the interest form. Public hosted Core eligibility, a plan-enabled
  client, and Codex entitlement have not been established. The OpenAI Platform API key path
  does not link a ChatGPT plan or provide Codex account access.
- [Anthropic Linked billing](https://platform.claude.com/docs/en/manage-claude/oauth-apps/linked-billing/set-up-your-app)
  is a separate Console beta with workload identity, app registration and customer consent.
  Core does not have a verified registration and the integration here uses a customer-owned
  Claude Console API key. A personal Claude subscription cannot be used in place of this key.
- [Gemini API billing](https://aistudio.google.com/docs/billing) is assigned to the Google Cloud
  API project. An interactive Google sign-in does not supply a Gemini project API credential.
