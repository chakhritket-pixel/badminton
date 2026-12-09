CREATE TABLE IF NOT EXISTS public.courtbook_preview_workspaces (
    id TEXT PRIMARY KEY CHECK (id ~ '^[a-f0-9]{32}$'),
    expires_at TIMESTAMPTZ NOT NULL
);
