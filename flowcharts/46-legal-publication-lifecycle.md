# Legal publication lifecycle

The approval and publication path after the audit is planned. Only the audit
and unpublished public status are implemented. No final document has been
approved or published.

```mermaid
flowchart TD
  Audit[Repository and operational audit] --> Facts{Owner confirms facts?}
  Facts -->|No| Pending[Pending legal approval]
  Facts -->|Yes| Counsel[Qualified legal review]
  Counsel --> Approved{Final text and metadata approved?}
  Approved -->|No| Pending
  Approved -->|Yes| Future[Future publication implementation]
  Future --> Verify[Verify version, hash, access and acceptance]
  Verify --> Publish[Publish approved version]
```
