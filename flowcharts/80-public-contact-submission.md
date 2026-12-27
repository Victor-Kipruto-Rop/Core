# Public contact submission

```mermaid
flowchart LR
  Visitor[Visitor on /contact] --> Form[Validate fields and prevent concurrent submit]
  Form --> Proxy[Marketing /api/contact]
  Proxy --> API[Core POST /api/v1/contact]
  API --> Guard[JSON size, validation, honeypot, Redis rate limit]
  Guard --> DB[(PostgreSQL contact_inquiries)]
  DB --> Mail[SMTP confirmation and support notification]
  Mail --> Result[Inquiry reference and feedback]
  DB --> Result
```

The inquiry is committed before mail delivery. A delivery failure leaves the record available for operator follow-up.
