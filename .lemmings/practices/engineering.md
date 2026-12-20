# Engineering conventions

Read applicable AGENTS.md files, the project's architecture and style guidance, .editorconfig, build settings, analysers, CI and existing tests before advising. For a project with a .constitution directory, read its architecture, coding style and verification files. Specific project rules govern.

## Ownership and design

Keep each business rule with the module that owns its state. Call it through a narrow public operation. Keep dependencies acyclic. An endpoint maps transport details. The application coordinates work. The business rule decides. Infrastructure persists the decision. Avoid an extra abstraction around a stable API without a demonstrated need. Reuse an existing boundary.

Specify what survives a failure. Check concurrent updates with the real storage provider in an isolated environment when concurrency is part of the promise. For external effects explain ordering, retry behaviour and duplicates. Run public compatibility checks for published APIs. Record the rationale for consequential decisions.

## Style and verification

Use the repository's names, supported language versions and analyzers. Avoid unrelated formatting churn. Prefer explicit domain outcomes for ordinary refusals. Keep unexpected failures observable. Propagate cancellation, avoid blocking I/O and dispose resources you own. Use structured logs without secrets. Do not hide warnings.

For .NET, check global.json, Directory.Build.props, project targets and the actual test platform. Run the required frameworks, rebuild before --no-build and confirm focused selection. Use fixed DateTimeOffset instants for elapsed time. For EF Core persistence check a fresh context or request. Follow project conventions for nullability and async suffixes. Keep transport APIs outside domain policy.

For UI changes, ask Tess to plan one critical user journey, exercise the real running application in a disposable environment, then reload and inspect results. Retain only sanitised evidence. A repaired selector may restore a broken test. Never silently rewrite the expected result or skip an unresolved case.
