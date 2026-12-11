# plumbline

Plumbline is a Jira/Confluence Forge app for construction RFI workflows.

## Phase 1 sample

The Jira global page provides **Load Sample Project** and **Remove Sample** actions.
The loader uses the current user's first accessible service-desk Jira project (or first
accessible project) and first accessible Confluence space. It creates a fictional
specification page, answered sample RFIs, an approved change order, and an open RFI
with intentionally missing location details. It records the created issue keys and page
ID so removal only targets resources created by Plumbline.

The app's first use of Forge SQL requires the SQL module to be enabled and its schema
migrations to complete. Adding SQL and the Jira/Confluence scopes requires an app
major-version upgrade and installation consent.

## RFI review workflow

The issue panel can queue analysis for an RFI, hold it when location or drawing details
are missing, and accept a clarification before retrying evidence retrieval. For complete
RFIs, Plumbline reads an accessible Confluence specification page, pins the citation to
the page version, and only considers a completed/approved Jira change order when its
stated Grid matches the RFI location. Numeric and section references are verified before
a draft is shown for human review. The app does not publish an official response.

Confluence page retrieval requires `read:page:confluence`. Review and approve the scope
upgrade during installation; the issue panel and Rovo tools use the current user's
permissions and do not bypass Jira or Confluence access controls.

## Local checks

```powershell
npm test
forge lint
forge build
```
