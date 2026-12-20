# The contract

A case lives in `specs/ID/`. Keep the exact user request or issue reference in `source` and link decisions. Redact sensitive data. Follow existing project conventions and reference its canonical spec from this concise runner contract. Do not let client-specific prompts become the source of truth.

- **Requirements.** Maya describes an observable outcome, explicit exclusions and questions. Resolve decisions affecting expected results. Use unique criteria with given, when, then and effects. Specify what is preserved on failure.
- **Design.** After human requirements approval, name the owner, public operation, failure behaviour and consequences. For consequential choices record alternatives and the reason in the project's decision records. Follow [engineering conventions](engineering.md).
- **Tasks.** After design review and human approval, map each task to criteria, test files and a named focused check. Prefer one independently verifiable behaviour per task. Keep a test and its implementation together. Tess reviews design and tasks before their respective human approvals.
- **Changes.** Edit the affected phase and refresh dependent reviews and approvals. Use amend if implementation already started. Prior evidence remains in history. Never invent approvals for the human.
- **Bug.** An issue and a reproducing test can be sufficient. Confirm the failing behaviour on the original code. Distinguish the likely cause from an alternative. If the original already works, stop with the evidence. A changed requirement belongs in a feature.
- **Refactor.** Establish the existing passing behaviour first. Keep the public contract and test expectations fixed.
- **Editorial.** Check facts, links, paths and examples. Use light only for changes without semantic effects.

The user can ask Alex to draft, switch cases, explain current status, review, implement a task, or run a finite batch in natural language. No client-specific slash commands are required.
