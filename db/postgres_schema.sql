-- HE AI VISION INSPECTION PRO
-- PostgreSQL-Compatible Schema for Internal Server Production Deployment

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'engineer', 'qa_inspector', 'operator')),
  line_access TEXT NOT NULL DEFAULT 'HE1,HE2,HE3,HE4,HE5',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_lines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS part_numbers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  model_series TEXT NOT NULL,
  tube_rows INTEGER NOT NULL DEFAULT 2,
  tube_cols INTEGER NOT NULL DEFAULT 12,
  tube_type TEXT NOT NULL DEFAULT 'Copper 9.52mm',
  fin_pitch_mm DOUBLE PRECISION NOT NULL DEFAULT 1.8,
  pallet_target_qty INTEGER NOT NULL DEFAULT 24,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inspection_modules (
  slug TEXT PRIMARY KEY,
  name_th TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  enabled BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS camera_configurations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('usb_webcam', 'ip_rtsp', 'industrial_gige')),
  device_id TEXT NOT NULL DEFAULT '',
  rtsp_url TEXT NOT NULL DEFAULT '',
  bridge_stream_url TEXT NOT NULL DEFAULT '',
  resolution_width INTEGER NOT NULL DEFAULT 1280,
  resolution_height INTEGER NOT NULL DEFAULT 720,
  fps INTEGER NOT NULL DEFAULT 30,
  assigned_module TEXT NOT NULL DEFAULT 'shared',
  line_id TEXT NOT NULL REFERENCES production_lines(id),
  status TEXT NOT NULL DEFAULT 'untested',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ai_models (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  module_slug TEXT NOT NULL REFERENCES inspection_modules(slug),
  framework TEXT NOT NULL,
  version TEXT NOT NULL,
  endpoint_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('not_configured', 'active', 'offline', 'validation_required')),
  min_confidence DOUBLE PRECISION NOT NULL DEFAULT 0.75,
  validated_samples INTEGER NOT NULL DEFAULT 0,
  validated_accuracy DOUBLE PRECISION NULL,
  last_health_check TIMESTAMPTZ NULL,
  last_health_message TEXT NULL,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS module_configurations (
  module_slug TEXT PRIMARY KEY REFERENCES inspection_modules(slug),
  config_json JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inspection_records (
  id TEXT PRIMARY KEY,
  inspection_code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  line_id TEXT NOT NULL REFERENCES production_lines(id),
  part_number TEXT NOT NULL,
  module_slug TEXT NOT NULL REFERENCES inspection_modules(slug),
  result TEXT NOT NULL CHECK (result IN ('OK', 'NG', 'REVIEW', 'ERROR', 'HOLD')),
  defect_type TEXT NOT NULL DEFAULT 'None',
  confidence DOUBLE PRECISION NULL,
  ai_model_version TEXT NOT NULL DEFAULT 'NONE',
  image_ref TEXT NULL,
  operator_name TEXT NOT NULL,
  processing_time_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS inspection_images (
  id TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspection_records(id) ON DELETE CASCADE,
  image_data_url TEXT NOT NULL,
  width INTEGER NOT NULL DEFAULT 0,
  height INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pallet_counting_records (
  id TEXT PRIMARY KEY,
  inspection_id TEXT NOT NULL REFERENCES inspection_records(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  line_id TEXT NOT NULL REFERENCES production_lines(id),
  part_number TEXT NOT NULL,
  target_quantity INTEGER NOT NULL,
  actual_quantity INTEGER NOT NULL,
  difference INTEGER NOT NULL,
  counting_status TEXT NOT NULL CHECK (counting_status IN ('MATCH', 'SHORTAGE', 'EXCESS', 'REVIEW')),
  layout_rows INTEGER NOT NULL,
  layout_cols INTEGER NOT NULL,
  missing_positions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  operator_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS trial_checklists (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  test_date TEXT NOT NULL,
  line_id TEXT NOT NULL REFERENCES production_lines(id),
  part_number TEXT NOT NULL,
  camera_model TEXT NOT NULL DEFAULT '',
  ai_model_version TEXT NOT NULL DEFAULT 'NONE',
  tester_name TEXT NOT NULL,
  reviewer_name TEXT NOT NULL DEFAULT '',
  comments TEXT NOT NULL DEFAULT '',
  evidence_attachment TEXT NOT NULL DEFAULT '',
  offline_shadow_trial_approved BOOLEAN NOT NULL DEFAULT FALSE,
  production_ai_approved BOOLEAN NOT NULL DEFAULT FALSE,
  production_approval_notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS checklist_items (
  id TEXT PRIMARY KEY,
  checklist_id TEXT NOT NULL REFERENCES trial_checklists(id) ON DELETE CASCADE,
  category TEXT NOT NULL,
  category_title TEXT NOT NULL,
  code TEXT NOT NULL,
  title_th TEXT NOT NULL,
  title_en TEXT NOT NULL,
  critical_safety BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL CHECK (status IN ('PASS', 'FAIL', 'PENDING', 'N/A')),
  comment TEXT NOT NULL DEFAULT '',
  evidence_note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS checklist_evidence (
  id TEXT PRIMARY KEY,
  checklist_id TEXT NOT NULL REFERENCES trial_checklists(id) ON DELETE CASCADE,
  item_code TEXT NOT NULL,
  file_name TEXT NOT NULL,
  attachment_ref TEXT NOT NULL,
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_audit_logs (
  id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_inspection_records_created ON inspection_records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inspection_records_line_module ON inspection_records(line_id, module_slug, result);
CREATE INDEX IF NOT EXISTS idx_pallet_records_created ON pallet_counting_records(created_at DESC);
