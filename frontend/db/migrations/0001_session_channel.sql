ALTER TABLE web_sso_sessions ADD COLUMN channel text NOT NULL DEFAULT 'web'
  CONSTRAINT web_sso_sessions_channel_check CHECK (channel IN ('web', 'mobile'));
