# Red, green, refactor

1. After preflight, agree on the test file and focused command from the project's check registry. Prefer observable behaviour through the public boundary. Use deterministic inputs and bounded waits.
2. Ben writes the smallest test and runs it against the unmodified behaviour. Inspect the assertion name, location, expected and actual values. A build error, empty selection, missing adapter, blocked fixture or skip is not red. Investigate unexpected success. If the result was already correct, retain evidence and avoid changing production.
3. Alex records red through the runner. A human reviews the failing assertion unless they authorised a bounded feature batch. For refactoring capture an existing passing baseline instead.
4. Ben changes just enough production code to pass. Keep inputs and expected results fixed. Rebuild as needed. Simplify and rerun the focused test. Reproduce behavioural findings from review in an additional failing test. If a finding is purely architectural use the narrowest failing boundary check. Do not create a spurious failure. Escalate for replanning when no valid red is possible.
5. Alex records green. Fresh reviewers check the current tree. Required suites, formatters in check mode, analysers and integration checks must pass on the final content. Reassess earlier behaviours during convergence.

Report revision, relevant working changes, command, target framework, assertion or human observation, counts and skips. Missing, stale or incomplete evidence blocks completion. If a project needs a different runner, use its normal local script to emit an explicit success, failure or blocked marker. A crashed process is never a passing check.
