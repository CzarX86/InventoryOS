---
active_decisions:
  - id: shadcn_ui
    name: Use shadcn/ui for Expansion Track
    status: Active
  - id: expansion_tdd
    name: TDD for Expansion Track
    status: Active
  - id: evolution_api
    name: WhatsApp via Evolution API (VPS)
    status: Active
  - id: custom_ai_orchestrator
    name: Custom AI Orchestrator Layer
    status: Active
  - id: multi_model_strategy
    name: DeepSeek (Default) + Gemini (Escalation)
    status: Active
  - id: client_side_gemini
    name: Direct Gemini API Calls (Client-Side)
    status: Superseded
  - id: lint_only_changed
    name: ESLint on Changed Files Only
    status: Active
  - id: whatsapp_metadata_cache
    name: WhatsApp Group Metadata Caching
    status: Active
  - id: dual_status_monitor
    name: Dual-Status (Webhook/AI) Monitoring
    status: Active
  - id: finops_realtime_aggregation
    name: Real-time AI Cost Aggregation
    status: Active
  - id: typescript_migration
    name: Gradual Migration to TypeScript
    status: Active
  - id: ai_cost_reduction
    name: AI Cost Reduction - Relevance Filter & Batching
    status: Active
  - id: webhook_async_buffer
    name: Async Webhook Buffering (Inbox Pattern)
    status: Active
  - id: unified_observability_wrapper
    name: Unified Error Handling & Structured Logging
    status: Active
  - id: finops_kill_switch
    name: FinOps Monthly Budget Kill Switch
    status: Active
  - id: access_approval_gate
    name: Server-owned access approval and workspace claims
    status: Active
  - id: crm_company_contact_history
    name: Company/contact CRM with immutable interaction history
    status: Active
---

# Technical Decisions Log (ADR)

## Decision: AI Cost Reduction - Relevance Filter & Batching
- **Decision**: Implement a Layer 0 Relevance Filter to only process messages from contacts/groups explicitly marked as "active" in the Review Queue.
- **Reason**: Processing high volumes of WhatsApp messages with LLMs generates unpredictable and potentially high costs. Filtering noise ensures we only extract transactions from relevant sources.
- **Implications**: Requires users to manually activate monitoring for a contact/group before AI extraction occurs.
- **Status**: Active.

## Decision: Server-owned access approval and workspace claims
- **Decision**: Treat Google authentication as identity only. New users remain `pending` until an approved admin changes the status, and Firestore access is gated by server-issued `accessApproved`, `accessAdmin`, and `workspaceId` claims.
- **Reason**: Prevent authenticated-but-unapproved users from reading or mutating inventory and CRM data, while keeping approval inside the platform.
- **Implications**: Production requires `PLATFORM_OWNER_EMAIL`, `PLATFORM_ADMIN_EMAIL`, and a stable `PLATFORM_WORKSPACE_ID` configured as Firebase Function secrets. The owner is deliberately excluded from access lists and identity UI, while the configured administrator is visible and can be managed by the owner.
- **Status**: Active.

## Decision: Company/contact CRM with immutable interaction history
- **Decision**: Model `accounts` as companies, `contacts` as people, and `crm_events` as the interaction timeline. Equipment relationships use `interests` and `installed_base`; WhatsApp matching uses explicit remote ID first, then primary or additional normalized phone digits.
- **Reason**: Preserve the customer's spreadsheet shape while supporting multiple contacts per company, roles, follow-up dates, full company addresses, multiple communication channels, equipment context, and asynchronous WhatsApp enrichment.
- **Implications**: The UI uses a contact list/detail flow with modal creation and progressive company autocomplete. WhatsApp status is captured per phone and the backend derives matching fields; the UI does not expose a remote ID field. Manual next-contact dates cannot be overwritten by AI. WhatsApp enrichment is applied only when a CRM contact is linked, and all records carry the shared `workspaceId` boundary.
- **Status**: Active.

## Decision: Build-time Firebase configuration per environment
- **Decision**: Inject the public Firebase web configuration during each static frontend build, using the staging project for staging hosting and the production project for production hosting.
- **Reason**: The exported Next.js bundle cannot resolve runtime Firebase environment variables in the browser. Missing values leave Firebase Auth uninitialized and make the Google login action appear unresponsive.
- **Implications**: `NEXT_PUBLIC_FIREBASE_*` values are deployment inputs, not committed secrets. Production and staging must be built separately or with explicit environment injection; the login flow also falls back to redirect when browser pop-ups are blocked.
- **Status**: Active.

## Decision: Local-only development auth bypass
- **Decision**: Development can use a fake approved administrator when `NEXT_PUBLIC_LOCAL_AUTH_BYPASS=true` is loaded from the ignored `.env.development.local` file. The bypass is additionally restricted to `NODE_ENV=development`.
- **Reason**: Allow fast local UI/flow validation without requiring Google OAuth or an approved Firebase account.
- **Implications**: Firebase initialization is disabled while the bypass is active, preventing the fake user from reading or writing staging/production data. Production builds cannot activate this path.
- **Status**: Active.

## Decision: CRM performance attribution and KPI contract
- **Decision**: Attribute employee performance from `crm_events.actorUserId`, fall back to a non-system `ownerId` only when necessary, and keep system/unknown activity under an explicit unassigned bucket. The first dashboard KPI set is registered calls, explicit `contact_interaction` events, distinct contacts reached, scheduled follow-ups, overdue follow-ups, channel mix, and attribution coverage.
- **Reason**: CRM v1 records do not yet contain call duration, connection state, call outcome, conversion, or revenue attribution. The dashboard must remain source-backed and avoid presenting inferred business performance as fact.
- **Implications**: Automated WhatsApp activity is visible but does not inflate an employee's ranking. Adding conversion or quality KPIs requires new captured fields and tests before the dashboard contract is expanded.
- **Status**: Active.

## Decision: Reversible CRM deletion and administrator-only reporting
- **Decision**: Contacts use a server-owned soft-delete/recycle-bin flow. Only approved administrators can move a contact to the lixeira or restore it; operational users retain access to normal CRM work but cannot directly delete records, rewrite `crm_events`, or change ownership/workspace/lifecycle metadata. Mass performance/report exports remain administrator-only and are generated through server-owned paths.
- **Reason**: A test contact must be removable without making accidental or irreversible data loss easy. Customer relationship history is critical business data and should remain auditable and recoverable while teams collaborate on day-to-day fields.
- **Implications**: `deleteCrmContact` snapshots the contact for 90 days in `crm_deleted_records`, marks the contact as deleted, writes `system_audit_logs`, and leaves related interactions available for restoration. Hard deletion and long-term backup retention require a separate retention/DSAR process; this flow is not a substitute for scheduled Firestore/GCP backups.
- **Status**: Active.

## Decision: Bounded server snapshot for CRM performance
- **Decision**: The Performance screen loads through the `getCrmPerformanceSnapshot` callable instead of opening separate client-side realtime listeners for events, contacts, companies and users. For 7/30/90-day views, the backend requests only the selected period and its comparable previous period; all-time views retain a bounded 2,000-event safety cap. Read access is granted to any approved workspace member via `ensureWorkspaceMember`; administrator-only gates remain for mutations, deletions and mass exports.
- **Reason**: The previous implementation delayed first render while downloading and subscribing to up to 3,500 documents across four independent streams. Performance analytics do not need realtime updates at event granularity, and a single server snapshot reduces latency, browser listeners and read amplification.
- **Implications**: Changing the period triggers one bounded refresh. The `crm_events(workspaceId, occurredAt)` composite index is required. A future high-volume analytics phase should replace the all-time cap with materialized aggregates rather than increasing client limits.
- **Status**: Active.

## Decision: Snapshot the communication channel used for CRM interactions
- Decision: Manual phone, WhatsApp, and e-mail interactions store a snapshot of the specific phone number or e-mail address used, including its label and whether it came from the contact profile or was entered for that interaction.
- Reason: Contact channel records remain editable, while the interaction timeline is append-only. A snapshot preserves what was used at the time of the interaction.
- Implications: The CRM requires a channel choice for manual phone, WhatsApp, and e-mail events, and allows a one-off value when the used channel is not saved on the contact. Older events remain valid without a channel snapshot.
- Status: Active.

## FinOps Architecture Overview

### AI Cost Aggregation Flow
```mermaid
graph TD
    FE[Frontend]
    CF_ACT[Firebase Cloud Functions - User Logic]
    DB_DOM[Firestore - Domain Data]
    DB_AI[Firestore - AI Runs]
    CF_FIN[Firebase Cloud Functions - FinOps Aggregator]
    DB_FIN[Firestore - Monthly Usage]

    FE -->|User Action| CF_ACT
    CF_ACT -->|Final Commit| DB_DOM
    DB_AI -->|Trigger| CF_FIN
    CF_FIN -->|Monthly Summary| DB_FIN
    DB_FIN --> FE
```

### Monthly Usage Summary Schema (FinOps)
Location: `system_usage/ai_usage_summary_{YYYYMM}`
```json
{
  "month": "YYYYMM",
  "totalCostUsd": "number (incremented)",
  "totalTokens": "number (incremented)",
  "totalRequests": "number (incremented)",
  "tasks": {
    "whatsapp_extraction": {
      "cost": "number",
      "count": "number"
    }
  },
  "updatedAt": "serverTimestamp"
}
```

## Decision: Adopt `shadcn/ui` for Expansion Track
- **Decision**: All new user interface components part of the Expansion Track must use `shadcn/ui`.
- **Reason**: Standardize the modern look and feel of the new modules while speeding up UI development using accessible, production-ready components.
- **Implications**: Legacy UI components (Inventory) will coexist; gradual migration is encouraged when updating existing screens.
- **Status**: Active.

## Decision: Test-Driven Development (TDD) for Expansion Features
- **Decision**: Mandatory TDD for any new feature in the `Expansion Track`.
- **Reason**: Ensure system reliability, prevent regressions in the production inventory system, and maintain high code quality as complexity grows.
- **Implications**: Development speed may be perceived as slower in the short term, but maintenance burden and bug count are significantly reduced.
- **Status**: Active.

## Decision: Evolution API for WhatsApp Integration
- **Decision**: Use `Evolution API` (v2) hosted on a VPS for WhatsApp connectivity.
- **Reason**: Provides a robust, multi-instance, and feature-rich interface for WhatsApp (via Baileys) without the overhead or restrictions of the official Meta API.
- **Implications**: Requires managing a VPS; necessity for logical isolation from other projects.
- **Status**: Active.

## Decision: AI Orchestrator (Custom Implementation)
- **Decision**: Avoid using complex frameworks like `LangChain` or `Agno`. Build a custom, lightweight AI Orchestrator.
- **Reason**: Maximize predictability, simplify testing, and ensure full control over the AI's execution flow (plan, execute, query, write).
- **Implications**: Custom implementation of prompt versioning, cost tracking, and lineage logic.
- **Status**: Active.

## Decision: Multi-Model Strategy (DeepSeek / Gemini)
- **Decision**: Use `DeepSeek` as the default backend model and `Gemini` as an escalation path.
- **Reason**: Optimize for cost (DeepSeek) while maintaining high capability for complex, large-context, or multimodal tasks (Gemini).
- **Implications**: Requires abstraction layer for switching models and tracking specific performance/costs.
- **Status**: Active.

## Decision: Server-only Gemini and explicit secret rotation
- **Decision**: All app media extraction goes through the approved-user Firebase callable. Use the stable Gemini 3.1 Flash-Lite API for image/audio, including compatibility with cached clients that send Gemini 1.5/2.0 IDs. Deploy verifies secret metadata only; provision or rotate versions as a separate action.
- **Reason**: Preserve quota and audit controls, remove provider keys from builds, and stop creating billed copies on every deploy.
- **Implications**: The FinOps catalog uses [Google standard pricing](https://aistudio.google.com/docs/pricing#gemini-3.1-flash-lite); audio uses the audio rate as a conservative estimate for the full input when no modality split is used. Verify the key and model in staging before promotion. [Lifecycle and capabilities](https://aistudio.google.com/docs/models/gemini-3.1-flash-lite) must be checked before the next migration. Follow the release runbook for rotation and approval before permanent cleanup, including rollback references.
- **Status**: Proposed in the local correction branch; staging verification pending.

## Decision: ESLint on Changed Files Only
- **Decision**: CI only runs ESLint on files that were modified in the PR.
- **Reason**: Large technical debt in the legacy codebase makes a full repository lint scan impractical and noisy for PRs.
- **Implications**: Developers must ensure new code is clean and adheres to standards without being forced to fix old code.
- **Status**: Active.

## Decision: WhatsApp Group Metadata Caching
- **Decision**: Use a dedicated Firestore collection `whatsapp_groups` to cache human-readable group names against their JIDs.
- **Reason**: Evolution API message payloads (`messages.upsert`) typically provide only the identifier, making the activity monitor hard to read without a lookup table.
- **Implications**: Requires a multi-tier resolution strategy: checking incoming payload -> Firestore cache -> Evolution API `findGroupInfos` endpoint. Significantly improves UI observability and log clarity.
- **Status**: Active.

## Decision: Dual-Status Activity Monitoring
- **Decision**: Split the message status display into "Network/Webhook" (reception state) and "AI Processing" (extraction state).
- **Reason**: Decouples the message storage from the expensive/async AI processing, providing clear feedback on where a message is in the pipeline.
- **Implications**: Unified activity monitor becomes the source of truth for message digestion status.
- **Status**: Active.

## Decision: Real-time AI Cost Aggregation (FinOps)
- **Decision**: Implement a background aggregator (`aggregateAiUsage` function) that updates a single monthly summary document whenever an AI task completes.
- **Reason**: Querying thousands of individual `ai_runs` logs in the frontend is expensive (read costs) and slow. A summarized document allows for instant, cheap dashboard loading.
- **Implications**: Enables "Run-rate" projections and real-time budget monitoring without impacting Firebase performance or cost significantly.
- **Status**: Active.

## Decision: Gradual Migration to TypeScript
- **Decision**: All new features and modules in the `Expansion Track` must be written in TypeScript (`.ts` / `.tsx`). Legacy modules in JavaScript will coexist and be migrated incrementally when major changes occur.
- **Reason**: 
    - **Reliability**: Complex AI payloads and domain-heavy CRM entities (Contacts, Opportunities, Tasks) require strict type safety to prevent runtime errors.
    - **Maintainability**: Clear interfaces for the AI Orchestrator and Evolution API facilitate code reuse and safer refactoring.
    - **Developer Productivity**: Immediate IntelliSense feedback and compile-time validation of Firestore documents.
- **Implications**: 
    - Requires setting up a root `tsconfig.json` and configuring Next.js/Firebase Functions to support TS.
    - Potential friction when legacy JS components interact with TS-first modules; uses of `any` or `@ts-ignore` should be minimized but are permissible as a migration bridge.
- **Status**: Active.

## Decision: Async Webhook Buffering (Inbox Pattern)
- **Decision**: Refactor all webhooks to perform minimal work (reception + hashing) and save the payload to a "buffer" collection (`whatsapp_webhook_events`) before returning 200 OK.
- **Reason**: Ensures zero data loss if downstream processing (AI/Firestore triggers) lags or fails. Provides a clear retry path for ingestion.
- **Implications**: Decouples receipt from processing. Triggers now work on the buffered collection.
- **Status**: Active.

## Decision: Unified Observability Wrapper
- **Decision**: Every Cloud Function must be wrapped in `withHttpErrorHandling` or `withEventErrorHandling`. Logs must use `StructuredLogger`.
- **Reason**: Standardizes error responses (with Correlation IDs) and provides trace-ability across distributed logging.
- **Implications**: Simplifies error management; internal crashes are caught and attributed to trace IDs.
- **Status**: Active.

## Decision: FinOps Monthly Budget Kill Switch
- **Decision**: Implement a mandatory budget check in `aiTaskPlanner.ts` before any AI execution. If current month spend >= limit, the task fails with `budget_exceeded`.
- **Reason**: Prevents catastrophic cloud billing if an automated loop or malicious actor triggers high-volume AI calls.
- **Implications**: 
  - O orçamento é configurado no documento Firestore `system/config` (campo: `aiMonthlyBudgetLimitUsd`).
  - Se o documento não existir, o limite padrão é **$10.00 USD**.
  - Violações de limite geram um log de categoria `finops` na coleção `system_audit_logs`.
- **Status**: Active.

## Decision: Automatic free product catalog enrichment
- **Decision**: Enrich products in the legacy `inventory` collection automatically through the free Open Icecat catalog, using GTIN/EAN/UPC first and manufacturer part number or brand/model as fallbacks.
- **Reason**: Improve technical completeness without introducing a paid product-data API or allowing an AI model to invent specifications.
- **Implications**: New products and products whose identifying fields change are queried by a Firestore write trigger. The result stores provider, source URL, match method, confidence, structured specifications and lookup signature. Existing manually entered fields are preserved; products not found remain marked `not_found` for later manual enrichment.
- **Status**: Active.

## Decision: Server-owned CRM import with 90-day source retention
- **Decision**: CRM spreadsheet imports use callable functions for validation and commit. The browser uploads only to a workspace-scoped temporary path; normalized rows are confirmed explicitly and written in bounded server batches. Original files are retained for 90 days and then deleted by a scheduled cleanup.
- **Reason**: Keep parsing, deduplication and cross-record writes consistent across web and mobile clients, while preserving enough source material for support without creating a permanent document archive.
- **Implications**: The UI must show validation results before import. `crm_import_jobs` is read-only to clients and all mutations are callable-owned. Excel/CSV source data is never treated as trusted domain state until normalization and confirmation complete.
- **Status**: Active.

## Decision: Approval-first WhatsApp CRM writeback
- **Decision**: AI-extracted opportunities, tasks and cross-selling interests enter `crm_review_items` before creating operational CRM records when `crmAiWorkflow` is enabled. Approval and rejection are callable operations with actor and timestamp lineage.
- **Reason**: The requested workflow uses AI to identify needs and commercial opportunities, but the team must retain the final decision before customer-facing or operational records are created.
- **Implications**: WhatsApp timeline events may be written as historical context, while actionable records wait in Central de ações. Direct client writes to review items are prohibited by Firestore rules.
- **Status**: Active.

## Decision: Central AI gateway with measured-vs-estimated cost labels
- **Decision**: Configured browser AI requests use the `runAiExtraction` callable and the server planner. Cost records distinguish measured token usage from estimates and persist the pricing catalog source/version used for calculation.
- **Reason**: Prevent provider credentials from being part of the normal browser execution path and make every model call observable through one ledger. Token-based cost is more precise than fixed per-operation estimates but is still not a provider invoice.
- **Implications**: Firebase Functions and provider secrets must be configured for production AI. Official invoice reconciliation is optional and requires BigQuery Billing Export configuration. The direct client fallback is removed; automated tests mock the callable or the backend provider rather than shipping a key.
- **Follow-up implementation**: `reconcileAiBillingExport` now performs the optional BigQuery reconciliation when `BILLING_EXPORT_PROJECT_ID`, `BILLING_EXPORT_DATASET` and `BILLING_EXPORT_TABLE` are configured; the Admin UI keeps official cost distinct from token-ledger cost.
- **Follow-up implementation**: Optional provider secrets are not bound to callable Functions unless configured, so the absence of `DEEPSEEK_API_KEY` does not block a Gemini-only deployment.
- **Status**: Active.

## Decision: Bounded client collection reads
- **Decision**: Operational list screens must use a bounded read strategy: paginated inventory reads, period-scoped activity queries, one-shot reads for non-live queues, and batched CRM insight lookups instead of one listener per row.
- **Reason**: Unbounded Firestore listeners increase initial latency, repeated document reads and mobile data usage. N+1 listeners also make screen cost grow with the number of WhatsApp contacts displayed.
- **Implications**: Inventory exposes a “carregar mais” path and uses aggregation counts for global KPIs. Home reads only the current seven-day window. CRM, Central de ações and the WhatsApp review list refresh when the screen is opened; contact detail/history remains realtime only while selected. Queue screens disclose when their 100-record safety window is reached.
- **Status**: Active.

## Decision: Conservative CRM channel normalization
- **Decision**: Store each contact phone number and e-mail address as its own CRM channel entry and keep the contact's embedded arrays aligned with `contact_channels`. Split only recognizable values and retain unparseable text for manual editing. Store Brazilian numbers with a known DDD in E.164 form (`+55` plus the national number); keep digits-only matching fields separately and apply national masks only in the UI.
- **Reason**: Legacy data and pasted multi-value inputs can place several values in one field. Separating them supports editing, search, WhatsApp matching and future data correction without silently losing ambiguous content.
- **Implications**: The CRM editor and import path canonicalize valid phone values on save, suggest common labels through the same free-text field, and display Brazilian mobiles as `(DD) 9XXXX-XXXX` and landlines as `(DD) XXXX-XXXX`. The one-time Firestore migration is dry-run by default, targets production only when `--apply` is explicit, and writes a secure backup before changing documents. Historical `crm_events` remain immutable; legacy phone snapshots are formatted for display without rewriting the audit history.
- **Status**: Active.

## Decisao: Adiar o diretorio de fornecedores
- **Decisao**: Manter o cadastro e a consulta de fornecedores somente como ideia documentada, fora do escopo ativo. A proposta futura contempla pessoas fisicas e juridicas, contatos/canais e vinculos a itens existentes no catalogo.
- **Motivo**: O usuario decidiu nao implementar o diretorio agora e talvez retomar a ideia mais adiante.
- **Implicacoes**: Nao criar collections, feature flags, interfaces, fluxos de cotacao ou migracoes para esse diretorio sem uma nova repriorizacao explicita. A proposta e mantida em `expansion-track-backlog.md`.
- **Status**: Deferred.

## Decision: Fail-closed Evolution webhook authentication
- **Decision**: `evolutionWebhook` rejects with 500 when `EVOLUTION_WEBHOOK_SECRET` is unconfigured and 401 on signature mismatch; the previous insecure-accept mode and `default_secret` fallback were removed. Signature comparison is length-guarded and 401 logs no longer dump header values.
- **Reason**: Fail-open webhooks allow forged WhatsApp events, poisoned CRM data, and attacker-driven AI spend.
- **Implications**: `EVOLUTION_WEBHOOK_SECRET` is required per environment (see `release-pipeline.md`) and must match the value configured on the Evolution instance via `setWhatsappWebhook`, which refuses to run without it.
- **Status**: Active.

## Decision: Read-only team view on Home
- **Decision**: Administrators and the platform owner can select an approved teammate on Home and inspect that person's recent CRM activity through the `getWorkspaceHomeSnapshot` callable. The selected-user view is read-only; interaction creation is disabled and writes are never impersonated.
- **Reason**: Managers need the same operational overview employees use, while CRM history must remain correctly attributed to the authenticated user and must not reveal other workspaces.
- **Implications**: The callable enforces admin/owner authorization, same-workspace approved membership, bounded event queries, hidden-owner exclusion, and the `teamHomeView` feature flag. Shared inventory counts remain workspace totals. Composite indexes cover selected-user actor attribution and legacy owner attribution.
- **Status**: Active.

## Technical Reference
- **Project Context**: [agent_context.md](file:///Users/juliocezar/Dev/personal/InventoryOS/docs/agent_context.md)
- **Architecture Overview**: [architecture.md](file:///Users/juliocezar/Dev/personal/InventoryOS/docs/architecture.md)
- **Expansion Track Plan**: [expansion-track-plan.md](file:///Users/juliocezar/Dev/personal/InventoryOS/docs/expansion-track-plan.md)
