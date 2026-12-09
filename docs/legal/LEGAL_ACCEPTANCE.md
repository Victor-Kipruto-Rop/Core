# Legal acceptance integration

Status: **NOT_IMPLEMENTED** for a versioned agreement. The Keycloak registration
template invokes its inherited `termsAcceptance` macro, but no approved Terms
version or authoritative acceptance record exists. The presence of a checkbox
must not be reported as verified legal acceptance.

An eventual implementation must validate the current published document on the
server, require an unselected explicit choice, bind acceptance to the verified
user identity and the document version/hash, use a server UTC timestamp, and
deduplicate retries. Social sign-in and updated Terms paths must use the same
authoritative check. No acceptance is collected for the unpublished drafts.
