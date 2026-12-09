# Phase 08 legal hold deletion guard

See [Mermaid source](51-phase08-legal-hold.mmd). Privileged hold management writes a reason and audit event. The deletion path locks the same object row and rejects deletion while any active hold remains. This does not imply provider-level immutable storage.
