-- Set existing keys to expire 6 months from now
UPDATE api_keys
SET expires_at = NOW() + INTERVAL '180 days'
WHERE expires_at IS NULL AND status = 'active';
