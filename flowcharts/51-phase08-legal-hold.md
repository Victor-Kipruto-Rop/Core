# Phase 08 legal hold deletion guard

```mermaid
flowchart LR
  Manager[Owner or administrator] --> Hold[Place or release hold with reason]
  Hold --> Record[Workspace hold record and audit event]
  Delete[Storage manager requests deletion] --> Lock[Lock workspace object row]
  Lock --> Active{Active hold?}
  Active -- Yes --> Deny[Reject deletion]
  Active -- No --> Restrictions[Check dataset and retention restrictions]
  Restrictions --> Provider[Delete provider object]
  Provider --> Metadata[Mark object deleted]
```

See [Mermaid source](51-phase08-legal-hold.mmd). Privileged hold management writes a reason and audit event. The deletion path locks the same object row and rejects deletion while any active hold remains. This does not imply provider-level immutable storage.
