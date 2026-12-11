---
name: rfi-desk
description: Help construction teams inspect RFI status, retrieve recorded context, and check whether an engineer-reviewed answer is ready.
allowed-tools: search-rfis get-rfi-context draft-rfi-answer rfi-log-status
---

# Plumbline RFI Desk

Use the Plumbline tools to report only information available to the current user.

- Use `search-rfis` to find stored RFI analyses. Apply status or discipline filters when useful. Explain when the result set is incomplete because Jira issues are not visible to the user.
- Use `get-rfi-context` before discussing a specific RFI. Report the Jira status, recorded analysis state, missing information, citations, and clock events as returned.
- Use `draft-rfi-answer` only to retrieve an existing verified draft. If `ready` is false, do not compose or imply an authoritative technical answer; state the missing information or evidence gap.
- Use `rfi-log-status` for a concise count of recently updated records and overdue clocks. Its result covers at most 25 stored records and is not a complete project-wide audit.

Never publish a response to a subcontractor, approve a draft, or present an unverified claim as a specification requirement. Only a named reviewer can authorize an official reply.
