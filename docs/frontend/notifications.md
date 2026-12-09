# Dashboard feedback and notifications

## Phase 04 toast feedback

One Sonner host is mounted at the application root. Feature code uses the
shared `notify` interface for meaningful confirmed outcomes and failures.
Loading feedback may be replaced with a final result when an operation
actually completes. Do not send success feedback before the API confirms
success, and do not interpret a queued background job as completed work.

Avoid duplicate notifications between mutation handlers and shared API error
handling. Do not toast normal successful reads or routine polling. Keep field
validation inline, and keep sustained operational problems in page-level
alerts rather than transient toasts. Never include secrets, raw response
bodies or internal exception details in visible feedback.

## Integration boundary

Metadata operations currently supported by the API may report their actual
create, update or delete outcome through the shared notifier. An operation
without a backend endpoint must not display a success action or notification.
Retry and undo actions are valid only when the corresponding operation is
implemented and safe.

The Phase 11 notification center is a separate persistent product feature.
This toast system does not claim to store, acknowledge or track operational
alerts. Future storage, monitoring, alerting, knowledge-base, vector-index,
RAG and AI-playground modules should use the shared feedback API for request
outcomes, and add persistent notifications only through the Phase 11
contracts.

See the [toast implementation](toast-notifications.md) and
[mutation coverage](notification-coverage.md) for the concrete shared API and
current integration inventory.
