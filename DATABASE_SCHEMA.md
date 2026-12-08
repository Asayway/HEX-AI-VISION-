# Database Schema & Configuration Guide

HE AI VISION INSPECTION PRO uses **SQLite (`node:sqlite` in WAL mode with foreign keys enabled)** for single-station development/pilots and provides a **PostgreSQL-compatible schema (`db/postgres_schema.sql`)** for multi-line internal server production.

---

## 1. SQLite Configuration (Current Runtime)

- **Driver**: Node.js built-in `DatabaseSync` (`server/db.ts`)
- **Path**: Configured via `SQLITE_DB_PATH` (default `./data/he_vision.db`)
- **Pragmas**:
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA journal_mode = WAL;`
- **Seeded Master Data Only**: On first startup, `initDatabase()` seeds reference metadata only (`Users`, `ProductionLines` `HE1`–`HE5`, `InspectionModules`, 3 sample `PartNumbers`, 2 default `CameraConfigurations`, 5 `not_configured` `AIModels`, 5 independent `ModuleConfigurations`, and `SystemSettings`). **Zero fake inspection records, metrics, or completed checklists are ever seeded.**

---

## 2. Core Tables Overview

| SQLite Table | PostgreSQL Table | Purpose |
|---|---|---|
| `Users` | `users` | Future operator / QA engineer / admin accounts (`line_access`, `role`) |
| `ProductionLines` | `production_lines` | Production lines `HE1` through `HE5` |
| `PartNumbers` | `part_numbers` | Coil specifications (`tube_rows`, `tube_cols`, `tube_type`, `fin_pitch_mm`, `pallet_target_qty`) |
| `InspectionModules` | `inspection_modules` | Registry of the 5 inspection modules |
| `CameraConfigurations` | `camera_configurations` | Registered USB Webcam, IP/RTSP, and Industrial GigE profiles + bridge URLs |
| `AIModels` | `ai_models` | Per-module model metadata, `endpoint_url`, `status`, `min_confidence`, `validated_samples`, `validated_accuracy` |
| `ModuleConfigurations` | `module_configurations` | Independent per-module JSON/JSONB config (`ROI`, calibration, reference tubes/images, tolerances, pallet layout) |
| `InspectionRecords` | `inspection_records` | Saved inspection outcomes (`OK`, `NG`, `REVIEW`, `ERROR`, `HOLD`), `confidence`, `ai_model_version`, `operator_name` |
| `InspectionImages` | `inspection_images` | Base64 image frames linked via `inspection_id` (`ON DELETE CASCADE`) |
| `PalletCountingRecords` | `pallet_counting_records` | Detailed Target vs Actual counts, grid dimensions, and `missing_positions` |
| `TrialChecklists` | `trial_checklists` | Pre-Trial Checklist headers and `offline_shadow_trial_approved` / `production_ai_approved` gates |
| `ChecklistItems` | `checklist_items` | Individual checklist items (`critical_safety`, `PASS`/`FAIL`/`PENDING`/`N/A`) |
| `ChecklistEvidence` | `checklist_evidence` | Evidence references linked to checklist items |
| `SystemAuditLogs` | `system_audit_logs` | Immutable action trail (`actor`, `action`, `entity_type`, `entity_id`, `details`) |
| `SystemSettings` | `system_settings` | Global settings including locked `plc_integration_enabled = 'false'` |

---

## 3. PostgreSQL Migration Path (Internal Production)

1. Provision a PostgreSQL 15+ database on the internal plant server (`he_ai_vision`).
2. Apply the production DDL:
   ```bash
   psql -U postgres -d he_ai_vision -f db/postgres_schema.sql
   ```
3. Store connection credentials in server environment variables (`DATABASE_URL=postgresql://...` in `.env`, never in frontend code).
4. Replace `node:sqlite` queries in `server/db.ts` with parameterized `pg` (`Pool`) queries using `$1, $2, ...` placeholders matching `db/postgres_schema.sql` (`JSONB`, `TIMESTAMPTZ`, `BOOLEAN`).
5. **Recommended Image Storage Upgrade**: For high-volume production across `HE1`–`HE5`, migrate `inspection_images.image_data_url` from inline database blobs to internal object storage (e.g., MinIO or mounted NAS paths) storing only the file key/checksum in `inspection_records.image_ref`.

---

## 4. Backup & Retention

- **SQLite Safe Online Backup** (do not copy raw `.db` without checkpointing WAL):
  ```bash
  sqlite3 ./data/he_vision.db ".backup './backups/he_vision_$(date +%F).db'"
  ```
- **PostgreSQL Automated Backup**:
  ```bash
  pg_dump -Fc -U he_vision_app he_ai_vision > /var/backups/he_vision_$(date +%F).dump
  ```
- Exclude all database files and backups from Git (`.gitignore` ignores `data/`, `*.db*`, `*.sqlite*`).
