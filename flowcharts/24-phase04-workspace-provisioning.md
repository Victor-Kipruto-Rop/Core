# Standalone owner workspace onboarding

```mermaid
flowchart TD
    Verified[Verified account opens standalone onboarding] --> Existing{Workspace exists?}
    Existing -->|No| Kind[Choose individual or organization]
    Kind --> Profile[Configure workspace and organization profile]
    Profile --> Create[Create workspace and owner membership]
    Create --> Route[Open /onboarding/workspace]
    Existing -->|Yes| Access[Load selected workspace access]
    Access --> Completed{Membership onboarding complete?}
    Completed -->|Yes| Dashboard[Open workspace dashboard]
    Completed -->|No| Route

    Route --> Owner{Active owner?}
    Owner -->|No| Member[Continue member onboarding]
    Owner -->|Yes| WorkspaceProfile[Review or finish workspace profile]
    WorkspaceProfile --> Preferences[Choose default source sync mode]
    Preferences --> SavePreferences[Persist preference and audit update]
    SavePreferences --> Team{Invite teammates now?}
    Team -->|Invite| Invitation[Create invitation and report email delivery]
    Team -->|Skip| TeamSkipped[Persist explicit team skip]
    Invitation --> TeamDecision[Persist team decision]
    TeamSkipped --> Project
    TeamDecision --> Project[Create first workspace-scoped project]
    Project --> Infrastructure[Choose storage infrastructure provider]
    Infrastructure --> SaveInfrastructure[Persist infrastructure selection]
    SaveInfrastructure --> SourceChoice{Connect a data source?}
    SourceChoice -->|Skip| SourceSkipped[Persist explicit source skip]
    SourceChoice -->|Configure| Connector[Select executable connector with connection-test support]
    Connector[Configure source at /onboarding/{workspaceSlug}/data-sources] --> Credential[Optionally reference an authorized workspace credential]
    Credential --> PersistSource[Save source, then mark setup pending]
    PersistSource --> Test[Run server-side connection test]
    Test --> TestPassed{Test passed?}
    TestPassed -->|No| Retry[Show error and allow retry or explicit skip]
    Retry --> Test
    TestPassed -->|Yes| SourceVerified[Persist tested source as connected]
    SourceSkipped --> Destination
    SourceVerified --> Destination{Configure a destination?}
    Destination -->|Configure| Storage[Open /onboarding/{workspaceSlug}/storage in onboarding-only shell]
    Destination -->|Skip| DestinationSkipped[Persist explicit destination skip]
    Storage --> Pipeline
    DestinationSkipped --> Pipeline{Create a first pipeline?}
    Pipeline -->|Create| PipelineForm[Open /onboarding/{workspaceSlug}/pipelines for guided setup]
    Pipeline -->|Skip| PipelineSkipped[Persist explicit pipeline skip]
    PipelineForm --> Review
    PipelineSkipped --> Review[Review workspace and validate readiness]
    Review --> Ready{Server readiness checks pass?}
    Ready -->|No| Resume[Show blockers and resume the relevant step]
    Resume --> WorkspaceProfile
    Resume --> Preferences
    Resume --> Project
    Resume --> Infrastructure
    Resume --> SourceChoice
    Resume --> Destination
    Resume --> Pipeline
    Ready -->|Yes| Complete[Persist membership completion and audit event]
    Complete --> Confirmation[Show setup completion confirmation]
    Confirmation --> Dashboard[Open workspace dashboard]
```

See [Mermaid source](24-phase04-workspace-provisioning.mmd). Verified users
start in standalone onboarding, outside the dashboard shell. The owner flow
resumes from persisted workspace and membership data; required workspace
profile, preferences, a team decision, a first project, infrastructure choice,
and source decision are checked before completion. Source, destination, and
pipeline setup can be skipped explicitly where allowed. A source must be
persisted before its connection test because connector tests operate on stored
sources; failed tests remain resumable. Source, storage, and pipeline forms use standalone
`/onboarding/{workspaceSlug}/data-sources`, `/onboarding/{workspaceSlug}/storage`,
and `/onboarding/{workspaceSlug}/pipelines` routes inside an onboarding-only
shell and reuse the existing APIs. Successful completion is persisted and
audited by the API, shown on a completion confirmation screen, and followed by
explicit dashboard entry.
