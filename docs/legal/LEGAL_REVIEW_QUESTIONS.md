# Open questions for owner, counsel and engineering

**Review only.** Answers must be verified and recorded before any document is approved. The owner's request to find the “best” facts was checked against the repository: it does not contain an authoritative legal identity or business decision. Those fields remain bracketed.

## Owner

1. What is the exact registered legal name, legal form, registration number and postal/registered address? Provide an authoritative registration document or registry record.
2. Which email and postal channels are actively monitored for privacy requests, support and legal notices? Is a Data Protection Officer or representative appointed?
3. In which countries is Core actually offered, and where are its users and customer data located? Is Kenya the operator's establishment?
4. What is the minimum account age? Are organizations allowed to invite minors?
5. Is billing active anywhere, including manual invoices outside the app? If yes, provide pricing, taxes, refund policy and verified payment providers.
6. Identify the production host, database, identity, email, object-storage, queue, monitoring and any AI providers; supply contracts, subprocessor roles and regions.
7. Provide the real retention and backup schedule, deletion workflow, support process, incident response procedure and customer export path.
8. Confirm whether any customer data is sent to AI services, used for training, seen by human reviewers, or stored by a model provider.
9. Which connectors and pipeline actions are enabled in the production deployment and contractually offered?

## Counsel

1. Confirm whether the Kenya Data Protection Act, 2019 and which 2021 regulations apply, plus any other jurisdictions. Assess registration, notice, child-data, transfer and rights obligations using the [official source list](https://www.odpc.go.ke/data-protection-laws-kenya) and [Kenya Law Act](https://kenyalaw.org/akn/ke/act/2019/24/).
2. Allocate controller/processor roles by activity. Options for review: Core as controller for account/security administration; customer as controller and Core as processor for customer-selected source data; or a different allocation supported by actual contracts and operations. No option is selected here.
3. Assign lawful bases per activity only after facts are established. Candidate bases for analysis may include contract, consent, legitimate interests or legal obligation where the applicable law permits; this draft selects none.
4. Decide permitted customer data, sensitive-data handling, data-processing agreement, transfer mechanisms, subprocessors and rights-request procedure.
5. Decide ownership/license, confidentiality, security commitments, warranty language, indemnities and liability structure. Liability-cap options for negotiation could be no cap, fees paid in a defined period, a fixed amount, or category-specific caps; choose only after commercial facts and legal review.
6. Decide governing law and forum. Consider the operator's establishment, customer footprint, enforcement and dispute mechanisms; no jurisdiction or forum is chosen.
7. Decide minimum age, change notice, versioning, effective dates, whether fresh acceptance is required, and how Keycloak registration should handle an approved Terms version.

## Engineering

1. Capture clean-browser Keycloak and dashboard cookies, browser storage, domains, flags and expiration in each production environment.
2. Trace live data flows and region configuration for identity, SMTP, SQL, Redis, raw files, object storage, vector storage, monitoring and connector destinations. Confirm which services are actually active.
3. Confirm whether any prompt/model/embedding endpoint runs; if so trace payloads, provider, region, retention, training controls and human access.
4. Inventory all retention jobs, database rows, raw objects, logs, Keycloak accounts, queues and backups. Test deletion and export end to end with isolated nonpersonal fixtures.
5. Verify production TLS, encryption-key custody/rotation, access controls, logging redaction, incident alerts and backup access rather than inferring them from local settings.
6. Design and test immutable approved legal versions, server-side acceptance records tied to user/version/hash/time, and registration/social-login gates. Do not activate them with these drafts.
7. Confirm whether the development-only Privacy preview is disabled in every deployment that could be accessed by customers; production routes must stay status-only.
